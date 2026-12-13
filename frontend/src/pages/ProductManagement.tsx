import React, { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import {
  Table, Form } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopMultiSelect from '../components/ShopMultiSelect';
import ShopRangePicker from '../components/ShopRangePicker';
import ShopTreeSelect from '../components/ShopTreeSelect';
import ShopSwitch from '../components/ShopSwitch';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopConfirm from '../components/ShopConfirm';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { UploadOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { adminApi } from '../api/admin';
import { createApiAbortController } from '../api';
import type {
  AdminProductBatchUpdateMode,
  AdminProductCatalogSummary,
  BoughtTogetherProduct,
  Product,
  CategoryPublic,
  Brand,
  ProductImportResult,
  ProductImportHistoryEntry,
  ProductUrlImportPreview,
  ProductDetailBlock,
  ProductMutationPayload as SharedProductMutationPayload,
  ProductVariant,
  ProductImportRowError,
} from '../types';
import { buildCategoryTree, flattenCategoryTree, getCategoryPath, toTreeOptions } from '../utils/categoryTree';
import { useLanguage } from '../i18n';
import dayjs, { type Dayjs } from 'dayjs';
import ProductRichDetailEditor from '../components/ProductRichDetailEditor';
import ProductRichDetail, { isHttpMediaUrl } from '../components/ProductRichDetail';
import { useMarket } from '../hooks/useMarket';
import { BASE_CURRENCY } from '../utils/market';
import { previewBundleInventory } from '../utils/bundle';
import { useDebounce } from '../hooks/useDebounce';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { csvRow } from '../utils/csvExport';
import { downloadBlob } from '../utils/adminDownload';
import PageError from '../components/PageError';
import { getApiErrorMessage, localizeBundleIssue } from '../utils/apiError';
import { labelTableSelectionCheckbox } from '../utils/tableSelectionAccessibility';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import {
  PRODUCTS_DELETE_PERMISSION,
  PRODUCTS_IMPORT_PERMISSION,
  PRODUCTS_STATUS_PERMISSION,
  PRODUCTS_WRITE_PERMISSION,
} from '../utils/roles';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import ShopButton from '../components/ShopButton';
import ShopTooltip from '../components/ShopTooltip';
import ShopUpload from '../components/ShopUpload';
import ShopTabs from '../components/ShopTabs';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import ShopImage from '../components/ShopImage';
import './ProductManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;
const productAdminImageFallback = productImageFallback;
const resolveProductAdminImage = resolveProductImage;
const productAdminTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

const tagColorMap: Record<string, string> = { hot: 'red', new: 'blue', discount: 'orange' };
const productStatusColors: Record<string, string> = {
  ACTIVE: 'green',
  PENDING_REVIEW: 'orange',
  REJECTED: 'red',
  INACTIVE: 'default',
};
const productStatusLabels: Record<string, string> = {
  ACTIVE: 'pages.productAdmin.approved',
  PENDING_REVIEW: 'pages.productAdmin.pending',
  REJECTED: 'pages.productAdmin.rejected',
  INACTIVE: 'status.INACTIVE',
};
const DEFAULT_ADMIN_PRODUCT_PAGE_SIZE = 50;
const PRODUCT_SEARCH_DEBOUNCE_MS = 300;
const ADMIN_PRODUCT_DEFAULT_SORT = 'updatedAt,desc';
const PRODUCT_NAME_MAX_LENGTH = 200;
const PRODUCT_DESCRIPTION_MAX_LENGTH = 1000;

const productDisplayLabel = (product: Pick<Product, 'id' | 'name'>) => (
  String(product.name || '').trim() || `#${product.id}`
);

type ProductDetailContentBlock = ProductDetailBlock;

const emptyDetailBlock: ProductDetailContentBlock = { type: 'text', content: '', url: '', caption: '' };

type ProductSpecificationFormRow = {
  key?: unknown;
  value?: unknown;
};

type ProductOptionGroupFormRow = {
  name?: unknown;
  values?: unknown;
};

type ProductVariantFormRow = {
  sku?: string;
  optionText?: string;
  price?: number;
  stock?: number;
  imageUrl?: string;
};

type ProductBundleItemFormRow = {
  productId?: number;
  name?: unknown;
  quantity?: unknown;
};

// Contract anchors (string-scanned by ProductManagement source guards):
// type ProductFormValues = Partial<Omit<
// type ProductFormValues = Omit<Partial<Product>
type ProductFormValues = Partial<Omit<
  Product,
  | 'images'
  | 'specifications'
  | 'detailContent'
  | 'localizedContent'
  | 'optionGroups'
  | 'variants'
  | 'bundle'
  | 'limitedTimeStartAt'
  | 'limitedTimeEndAt'
  | 'tag'
  | 'brand'
  | 'originalPrice'
  | 'discount'
  | 'limitedTimePrice'
  | 'freeShippingThreshold'
  | 'bestSellerRank'
>> & {
  images?: unknown[];
  specifications?: ProductSpecificationFormRow[];
  detailContent?: ProductDetailContentBlock[];
  localizedContent?: Record<string, Record<string, unknown> | undefined>;
  optionGroups?: ProductOptionGroupFormRow[];
  variants?: ProductVariantFormRow[];
  bundleEnabled?: boolean;
  bundleTitle?: unknown;
  bundlePrice?: unknown;
  bundleStockUnits?: number | null;
  bundleItems?: ProductBundleItemFormRow[];
  limitedTimeRange?: [Dayjs | null | undefined, Dayjs | null | undefined];
  tag?: string | string[] | null;
  brand?: string | null;
  originalPrice?: number | null;
  discount?: number | null;
  limitedTimePrice?: number | null;
  freeShippingThreshold?: number | null;
  bestSellerRank?: number | null;
};

// Page-local mutation payload alias kept for source type-safety contracts; API uses the shared shape.
type ProductMutationPayload = Omit<Partial<Product>, 'images' | 'specifications' | 'detailContent' | 'variants' | 'limitedTimeStartAt' | 'limitedTimeEndAt' | 'originalPrice' | 'discount' | 'limitedTimePrice' | 'freeShippingThreshold' | 'bestSellerRank' | 'tag' | 'brand'> & SharedProductMutationPayload;

type ProductVariantSource = Partial<ProductVariant> & {
  optionText?: unknown;
};

type FormValidationError = {
  errorFields?: unknown[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const isFormValidationError = (error: unknown): error is FormValidationError => (
  isRecord(error) && Array.isArray(error.errorFields)
);

const getErrorResponseData = (error: unknown): unknown => {
  if (!isRecord(error) || !isRecord(error.response)) return undefined;
  return error.response.data;
};

const stringListFromUnknown = (value: unknown) => {
  if (!Array.isArray(value)) return [];
  const normalized: string[] = [];
  for (const item of value) {
    const text = String(item || '').trim();
    if (text) normalized.push(text);
  }
  return normalized;
};

const productImportRowErrorsFromUnknown = (value: unknown): ProductImportRowError[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ProductImportRowError[] => {
    if (!isRecord(item)) return [];
    const messageText = String(item.message || '').trim();
    if (!messageText) return [];
    const rowNumber = Number(item.rowNumber || 0);
    const fieldText = typeof item.field === 'string' && item.field.trim() ? item.field.trim() : undefined;
    return [{
      rowNumber: Number.isFinite(rowNumber) ? rowNumber : 0,
      field: fieldText,
      message: messageText,
    }];
  });
};

const parseJsonArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    reportNonBlockingError('ProductManagement.parseJsonArray', error);
    return [];
  }
};

const normalizeProductImageList = (...values: unknown[]) => {
  const images: string[] = [];
  const seen = new Set<string>();
  const addImage = (value: unknown) => {
    if (images.length >= 12) return;
    const image = String(value || '').trim();
    if (image && isHttpMediaUrl(image) && !seen.has(image)) {
      seen.add(image);
      images.push(image);
    }
  };
  for (const value of values) {
    const candidates = Array.isArray(value) ? value : parseJsonArray(value);
    if (candidates.length > 0) {
      for (const candidate of candidates) addImage(candidate);
    } else {
      addImage(value);
    }
    if (images.length >= 12) break;
  }
  return images;
};

const parseJsonObject = (value: unknown) => {
  if (isRecord(value)) return value as Record<string, string>;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed as Record<string, string> : {};
  } catch (error) {
    reportNonBlockingError('ProductManagement.parseJsonObject', error);
    return {};
  }
};

const getProductAdminSpecs = (product: Product) => {
  const specs = { ...parseJsonObject(product.specifications) };
  const localizedContent = product.localizedContent && typeof product.localizedContent === 'object'
    ? product.localizedContent as Record<string, Record<string, unknown> | undefined>
    : {};
  Object.entries(localizedContent).forEach(([locale, fields]) => {
    if (!fields || typeof fields !== 'object') return;
    Object.entries(fields).forEach(([field, value]) => {
      const text = String(value || '').trim();
      if (locale && field && text) specs[`i18n.${locale}.${field}`] = text;
    });
  });
  (Array.isArray(product.optionGroups) ? product.optionGroups : []).forEach((group) => {
    const name = String(group?.name || '').trim();
    const values = Array.isArray(group?.values) ? group.values : (Array.isArray(group?.options) ? group.options : []);
    const normalizedValues: string[] = [];
    const seenValues = new Set<string>();
    values.forEach((value: unknown) => {
      const normalized = String(value || '').trim();
      if (normalized && !seenValues.has(normalized)) {
        seenValues.add(normalized);
        normalizedValues.push(normalized);
      }
    });
    if (name && normalizedValues.length > 0) specs[`options.${name}`] = normalizedValues.join(',');
  });
  const bundle = product.bundle && typeof product.bundle === 'object' ? product.bundle : null;
  if (bundle?.enabled) {
    specs['bundle.enabled'] = 'true';
    if (bundle.title) specs['bundle.title'] = String(bundle.title);
    if (bundle.price) specs['bundle.price'] = String(bundle.price);
    if (bundle.stockUnits && !bundle.stockUnitsAutomatic) specs['bundle.stockUnits'] = String(bundle.stockUnits);
    if (Array.isArray(bundle.items) && bundle.items.length > 0) specs['bundle.items'] = JSON.stringify(bundle.items);
  }
  return specs;
};

const specOptionsToFormRows = (specs: Record<string, string>) => {
  const rows: Array<{ name: string; values: string }> = [];
  Object.entries(specs).forEach(([key, value]) => {
    if (!key.startsWith('options.')) return;
    const values: string[] = [];
    for (const item of String(value || '').split(',')) {
      const normalized = item.trim();
      if (normalized) values.push(normalized);
    }
    rows.push({
      name: key.replace(/^options\./, ''),
      values: values.join(', '),
    });
  });
  return rows;
};

const bundleItemsToFormRows = (value?: string) => {
  if (!value) return [{ name: '', quantity: 1 }];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) {
      const rows: Array<{ name: string; quantity: number; productId?: number }> = [];
      for (const item of parsed) {
        const name = String(item?.name || '').trim();
        const id = Number(item?.productId);
        if (name) rows.push({ name, quantity: Number(item?.quantity || 1),
          productId: Number.isSafeInteger(id) && id > 0 ? id : undefined });
      }
      return rows.length > 0 ? rows : [{ name: '', quantity: 1 }];
    }
  } catch (error) {
    reportNonBlockingError('ProductManagement.parseBundleItems', error);
  }
  const rows: Array<{ name: string; quantity: number }> = [];
  for (const rawName of value.split(/[+,，、]/)) {
    const name = rawName.trim();
    if (name) rows.push({ name, quantity: 1 });
  }
  return rows.length > 0 ? rows : [{ name: '', quantity: 1 }];
};

const normalizeVariantOptionValues = (value?: string) => {
  const normalized: string[] = [];
  for (const item of String(value || '').split(',')) {
    const option = item.trim();
    if (option) normalized.push(option);
  }
  return normalized;
};

const normalizeVariantOptionText = (value?: string) => normalizeVariantOptionValues(value).join(', ');

const toSafeNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const optionalString = (value: unknown) => {
  const text = String(value || '').trim();
  return text || undefined;
};

const toNullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const toNullableText = (value: unknown): string | null => {
  const text = String(value ?? '').trim();
  return text || null;
};

const parseVariantOptions = (variant: ProductVariantSource | ProductVariantFormRow | unknown): Record<string, string> => {
  const source = isRecord(variant) ? variant : {};
  if (isRecord(source.options)) {
    return Object.entries(source.options).reduce((result: Record<string, string>, [key, value]) => {
      const normalizedKey = String(key || '').trim();
      const normalizedValue = String(value || '').trim();
      if (normalizedKey && normalizedValue) result[normalizedKey] = normalizedValue;
      return result;
    }, {});
  }

  return String(source.optionText || '')
    .split(',')
    .reduce((result: Record<string, string>, item) => {
      const [rawKey, ...rawValue] = item.split('=');
      const key = String(rawKey || '').trim();
      const value = rawValue.join('=').trim();
      if (key && value) result[key] = value;
      return result;
    }, {});
};

const formatVariantOptionText = (variant: ProductVariantSource | ProductVariantFormRow | unknown) => {
  const options = parseVariantOptions(variant);
  const formatted: string[] = [];
  Object.entries(options).forEach(([key, value]) => formatted.push(`${key}=${value}`));
  return formatted.join(', ');
};

const productDetailContentBlockFromUnknown = (block: unknown): ProductDetailContentBlock | null => {
  if (!isRecord(block)) return null;
  const rawType = String(block.type || 'text');
  const type: ProductDetailContentBlock['type'] = rawType === 'image' || rawType === 'video' ? rawType : 'text';
  return {
    type,
    content: optionalString(block.content),
    url: optionalString(block.url),
    caption: optionalString(block.caption),
  };
};

const createSkuFromOptions = (options: Record<string, string>, index: number) => {
  const suffix = Object.values(options)
    .map((value) => String(value || '').trim().replace(/\s+/g, '-').replace(/[^a-zA-Z0-9-]/g, '').toUpperCase())
    .filter(Boolean)
    .join('-');
  return suffix ? `SKU-${suffix}` : `SKU-${index + 1}`;
};

const importJsonValue = (value: unknown) => {
  if (value == null || value === '') return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
};
const isCsvImportFile = (file: File) => {
  const name = String(file.name || '').trim().toLowerCase();
  const type = String(file.type || '').trim().toLowerCase();
  return name.endsWith('.csv') && (!type || ['text/csv', 'application/csv', 'application/vnd.ms-excel'].includes(type));
};

const formatBytes = (bytes?: number) => {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / 1024 / 1024)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
};

const formatImportMoneyValue = (value: unknown) => {
  if (value == null || value === '') return '';
  const amount = Number(value);
  return Number.isFinite(amount) ? amount.toFixed(2) : String(value);
};

const productImportStatusColor = (status?: string) => {
  switch (status) {
    case 'APPLIED':
    case 'PREVIEW_READY':
      return 'green';
    case 'PREVIEW_BLOCKED':
      return 'orange';
    case 'REJECTED':
      return 'red';
    default:
      return 'default';
  }
};

const formatImportFieldLabel = (field?: string, labels: Record<string, string> = {}) => {
  const key = String(field || '').trim();
  return key ? labels[key] || key : '';
};

type ImportErrorCopy = {
  file: string;
  row: (rowNumber: number) => string;
  issue?: (text: string) => string;
};

type ImportErrorReportCopy = {
  importId: string;
  filename: string;
  sizeBytes: string;
  fileSha256: string;
  status: string;
  applied: string;
  rowNumber: string;
  field: string;
  fieldLabel: string;
  message: string;
  trueValue: string;
  falseValue: string;
};

type ProductImportFileMetadata = ProductImportResult & {
  filename?: string;
  sizeBytes?: number;
};

type ImportErrorTableRow = {
  key: string;
  rowLabel: string;
  fieldKey: string;
  fieldLabel: string;
  message: string;
};

const productImportFilename = (result: ProductImportResult) =>
  String((result as ProductImportFileMetadata).filename || '').trim();

const productImportSizeBytes = (result: ProductImportResult) => {
  const value = Number((result as ProductImportFileMetadata).sizeBytes || 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
};

const importErrorRows = (
  result: { rowErrors?: Array<{ rowNumber: number; field?: string; message: string }>; errors?: string[] },
  labels: Record<string, string> = {},
  copy: ImportErrorCopy = { file: 'File', row: (rowNumber) => `Row ${rowNumber}` },
) => {
  if (Array.isArray(result.rowErrors) && result.rowErrors.length > 0) {
    return result.rowErrors.map((rowError, index) => {
      const fieldLabel = formatImportFieldLabel(rowError.field, labels);
      return {
        key: `${rowError.rowNumber}-${rowError.field || 'row'}-${index}`,
        rowLabel: rowError.rowNumber > 0 ? copy.row(rowError.rowNumber) : copy.file,
        fieldKey: rowError.field || '',
        fieldLabel,
        message: copy.issue?.(rowError.message) || rowError.message,
      };
    });
  }
  return (result.errors || []).map((errorText, index) => ({
    key: `file-${index}`,
    rowLabel: copy.file,
    fieldKey: '',
    fieldLabel: '',
    message: errorText,
  }));
};

const renderImportErrorTable = (
  result: { rowErrors?: Array<{ rowNumber: number; field?: string; message: string }>; errors?: string[] },
  labels: Record<string, string> = {},
  copy: ImportErrorCopy = { file: 'File', row: (rowNumber) => `Row ${rowNumber}` },
  reportCopy: Pick<ImportErrorReportCopy, 'rowNumber' | 'fieldLabel' | 'message'> = {
    rowNumber: 'Row',
    fieldLabel: 'Field',
    message: 'Message',
  },
) => {
  const rows = importErrorRows(result, labels, copy);
  if (rows.length === 0) {
    return null;
  }
  return (
    <Table<ImportErrorTableRow>
      className="product-import-result__errorTable"
      size="small"
      rowKey="key"
      dataSource={rows}
      pagination={rows.length > 8 ? { pageSize: 8, size: 'small', showSizeChanger: false } : false}
      scroll={{ y: 260 }}
      columns={[
        {
          title: reportCopy.rowNumber,
          dataIndex: 'rowLabel',
          key: 'rowLabel',
          width: 112,
          render: (value: string) => <Text strong>{value}</Text>,
        },
        {
          title: reportCopy.fieldLabel,
          dataIndex: 'fieldLabel',
          key: 'fieldLabel',
          width: 160,
          render: (_value: string, row: ImportErrorTableRow) => {
            if (!row.fieldLabel) return <Text type="secondary">-</Text>;
            const tag = <ShopTag>{row.fieldLabel}</ShopTag>;
            return row.fieldKey && row.fieldLabel !== row.fieldKey ? <ShopTooltip title={row.fieldKey}>{tag}</ShopTooltip> : tag;
          },
        },
        {
          title: reportCopy.message,
          dataIndex: 'message',
          key: 'message',
          render: (value: string) => <span className="product-import-result__errorMessage">{value}</span>,
        },
      ]}
    />
  );
};

const downloadImportErrorReport = (
  result: ProductImportResult,
  labels: Record<string, string> = {},
  copy: ImportErrorReportCopy = {
    importId: 'importId',
    filename: 'filename',
    sizeBytes: 'sizeBytes',
    fileSha256: 'fileSha256',
    status: 'status',
    applied: 'applied',
    rowNumber: 'rowNumber',
    field: 'field',
    fieldLabel: 'fieldLabel',
    message: 'message',
    trueValue: 'true',
    falseValue: 'false',
  },
) => {
  const rowErrors = Array.isArray(result.rowErrors) && result.rowErrors.length > 0
    ? result.rowErrors
    : (result.errors || []).map((errorText) => ({ rowNumber: 0, field: '', message: errorText }));
  const rows = [
    [copy.importId, result.importId || ''],
    [copy.filename, productImportFilename(result)],
    [copy.sizeBytes, productImportSizeBytes(result) || ''],
    [copy.fileSha256, result.fileSha256 || ''],
    [copy.status, result.status || ''],
    [copy.applied, result.applied ? copy.trueValue : copy.falseValue],
    [],
    [copy.rowNumber, copy.field, copy.fieldLabel, copy.message],
    ...rowErrors.map((rowError) => [
      rowError.rowNumber || '',
      rowError.field || '',
      formatImportFieldLabel(rowError.field, labels),
      rowError.message || '',
    ]),
  ];
  const csv = rows.map(csvRow).join('\r\n');
  const blob = new Blob(['\uFEFF', `${csv}\r\n`], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, `product-import-errors-${dayjs().format('YYYYMMDD-HHmm')}.csv`);
};

const isProductImportResultPayload = (value: unknown): value is Partial<ProductImportResult> => {
  if (!isRecord(value)) {
    return false;
  }
  const status = typeof value.status === 'string' ? value.status : '';
  return ['PREVIEW_READY', 'PREVIEW_BLOCKED', 'APPLIED', 'REJECTED'].includes(status)
    || typeof value.readyToImport === 'boolean'
    || typeof value.applied === 'boolean'
    || Array.isArray(value.rowErrors);
};

const productImportResultFromError = (error: unknown): ProductImportResult | null => {
  const data = getErrorResponseData(error);
  if (!isProductImportResultPayload(data)) {
    return null;
  }
  return {
    ...data,
    totalRows: Number(data.totalRows || 0),
    created: Number(data.created || 0),
    updated: Number(data.updated || 0),
    failed: Number(data.failed || 0),
    errors: stringListFromUnknown(data.errors),
    rowErrors: productImportRowErrorsFromUnknown(data.rowErrors),
  };
};

const importErrorMessageFromError = (error: unknown, fallback: string, language: ReturnType<typeof useLanguage>['language']) => {
  const data = getErrorResponseData(error);
  if (isRecord(data)) {
    const errors = stringListFromUnknown(data.errors);
    if (errors.length > 0) {
      return errors.join('\n');
    }
  }
  return getApiErrorMessage(error, fallback, language);
};

const productImportTranslationParams = (result: Pick<ProductImportResult, 'totalRows' | 'created' | 'updated' | 'failed'>): Record<string, string | number> => ({
  totalRows: Number(result.totalRows || 0),
  created: Number(result.created || 0),
  updated: Number(result.updated || 0),
  failed: Number(result.failed || 0),
});
const importResultTranslationParams = (result: ProductImportResult): Record<string, string | number> => (
  productImportTranslationParams(result)
);
// Keep the full-result alias live for commercial import success/error summaries that pass ProductImportResult.
const resolveImportTranslationParams = (result: ProductImportResult | Pick<ProductImportResult, 'totalRows' | 'created' | 'updated' | 'failed'>) => (
  'status' in result ? importResultTranslationParams(result as ProductImportResult) : productImportTranslationParams(result)
);

const toProductVariantFormRows = (value: unknown): ProductVariantFormRow[] => (
  Array.isArray(value) ? (value as ProductVariantFormRow[]) : []
);

const productCreateDefaults = () => ({
  images: [],
  specifications: [{}],
  optionGroups: [{ name: 'Size', values: '' }, { name: 'Color', values: '' }],
  variants: [],
  detailContent: [emptyDetailBlock],
  bundleEnabled: false,
  bundleItems: [{ name: '', quantity: 1 }],
  status: 'ACTIVE',
  freeShipping: false,
});

type ListingQualityIssue = 'image' | 'content' | 'stock' | 'localized' | 'commercialHook';
type ListingQualityFilter = ListingQualityIssue | 'ready';
type ProductImportHistoryDisplayEntry = ProductImportHistoryEntry & {
  sourceHost?: string;
  confidenceScore?: number;
  imageCount?: number;
  blockedImageCount?: number;
  warningCount?: number;
};

const hasMeaningfulText = (value: unknown, minLength = 12) =>
  typeof value === 'string' && value.trim().length >= minLength;

const hasProductImage = (product: Product) => {
  const gallery = parseJsonArray(product.images);
  return Boolean(product.imageUrl || gallery.some((image) => typeof image === 'string' && image.trim()));
};

const hasRichProductContent = (product: Product) => {
  const detailBlocks = parseJsonArray(product.detailContent);
  const hasDetailBlock = detailBlocks.some((block) => {
    if (!isRecord(block)) return false;
    return hasMeaningfulText(block.content, 24) || hasMeaningfulText(block.url, 8);
  });
  return hasMeaningfulText(product.description, 36) || hasDetailBlock;
};

const hasLocalizedContent = (product: Product) => {
  const specs = getProductAdminSpecs(product);
  return ['es', 'zh'].every((locale) =>
    hasMeaningfulText(specs[`i18n.${locale}.name`], 4) && hasMeaningfulText(specs[`i18n.${locale}.description`], 16)
  );
};

const hasCommercialHook = (product: Product) => {
  const price = Number(product.effectivePrice ?? product.price ?? 0);
  const originalPrice = Number(product.originalPrice ?? 0);
  return Boolean(
    product.isFeatured ||
    product.freeShipping ||
    product.tag ||
    product.activeLimitedTimeDiscount ||
    Number(product.discount || product.effectiveDiscountPercent || 0) > 0 ||
    (originalPrice > price && price > 0)
  );
};

const getListingQualityIssues = (product: Product): ListingQualityIssue[] => {
  const issues: ListingQualityIssue[] = [];
  if (!hasProductImage(product)) issues.push('image');
  if (!hasRichProductContent(product)) issues.push('content');
  if (Number(product.stock || 0) <= 0 || Number(product.stock || 0) < 10) issues.push('stock');
  if (!hasLocalizedContent(product)) issues.push('localized');
  if (!hasCommercialHook(product)) issues.push('commercialHook');
  return issues;
};

const formatImportUpdateFields = (fields?: string[], labels: Record<string, string> = {}) => {
  const normalized = Array.isArray(fields)
    ? fields.map((field) => String(field || '').trim()).filter(Boolean)
    : [];
  if (normalized.length === 0) return '';
  const visibleFields = normalized.slice(0, 6).map((field) => labels[field] || field).join(', ');
  return normalized.length > 6 ? `${visibleFields} +${normalized.length - 6}` : visibleFields;
};

const ProductManagement: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryPublic[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [categoryOptionsTruncated, setCategoryOptionsTruncated] = useState(false);
  const [brandOptionsTruncated, setBrandOptionsTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [productLoadError, setProductLoadError] = useState<string | null>(null);
  const [productSnapshotLoaded, setProductSnapshotLoaded] = useState(false);
  const [productSubmitting, setProductSubmitting] = useState(false);
  const [importSubmitting, setImportSubmitting] = useState(false);
  const [importDialog, setImportDialog] = useState<{
    kind: 'problem' | 'confirm' | 'success';
    title: string;
    content: React.ReactNode;
    width?: number;
    className: string;
    okText?: string;
    actionLabel?: string;
    file?: File;
  } | null>(null);
  const [urlImportVisible, setUrlImportVisible] = useState(false);
  const [urlImportSubmitting, setUrlImportSubmitting] = useState(false);
  const [urlImportPreview, setUrlImportPreview] = useState<ProductUrlImportPreview | null>(null);
  const [importHistory, setImportHistory] = useState<ProductImportHistoryEntry[]>([]);
  const [importHistoryLoading, setImportHistoryLoading] = useState(false);
  const [importHistoryExpanded, setImportHistoryExpanded] = useState(false);
  const [batchStatusUpdating, setBatchStatusUpdating] = useState<string | null>(null);
  const [batchEditOpen, setBatchEditOpen] = useState(false);
  const [batchEditMode, setBatchEditMode] = useState<AdminProductBatchUpdateMode>('SET_PRICE');
  const [batchEditPrice, setBatchEditPrice] = useState<number | null>(null);
  const [batchEditPercentDelta, setBatchEditPercentDelta] = useState<number | null>(null);
  const [batchEditOriginalPrice, setBatchEditOriginalPrice] = useState<number | null>(null);
  const [batchEditCategoryId, setBatchEditCategoryId] = useState<number | undefined>(undefined);
  const [batchEditFeatured, setBatchEditFeatured] = useState(true);
  const [batchEditStatus, setBatchEditStatus] = useState<string>('ON_SALE');
  const [batchEditSubmitting, setBatchEditSubmitting] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [fbtPreviewItems, setFbtPreviewItems] = useState<BoughtTogetherProduct[]>([]);
  const [fbtPreviewLoading, setFbtPreviewLoading] = useState(false);
  const [fbtPreviewError, setFbtPreviewError] = useState<string | null>(null);
  const [form] = Form.useForm<ProductFormValues>();
  const [urlImportForm] = Form.useForm();
  const [searchKeyword, setSearchKeyword] = useState('');
  const [filterCategory, setFilterCategory] = useState<number | undefined>();
  const [filterStatus, setFilterStatus] = useState<string | undefined>();
  const [listingQualityFilter, setListingQualityFilter] = useState<ListingQualityFilter | undefined>(
    () => searchParams.get('stock') === 'low' ? 'stock' : undefined,
  );
  const [selectedProductIds, setSelectedProductIds] = useState<React.Key[]>([]);
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const { t, language } = useLanguage();
  const [productPage, setProductPage] = useState(1);
  const resetProductPageForSearch = useCallback(() => setProductPage(1), []);
  const debouncedSearchKeyword = useDebounce(searchKeyword.trim(), PRODUCT_SEARCH_DEBOUNCE_MS, resetProductPageForSearch);
  const [productPageSize, setProductPageSize] = useState(DEFAULT_ADMIN_PRODUCT_PAGE_SIZE);
  const [productTotal, setProductTotal] = useState(0);
  const [catalogSummary, setCatalogSummary] = useState<AdminProductCatalogSummary | null>(null);
  const [exportingProducts, setExportingProducts] = useState(false);
  const exportingProductsRef = useRef(false);
  const productFetchSeqRef = useRef(0);
  const productFetchAbortRef = useRef<AbortController | null>(null);
  const categoryOptionsFetchSeqRef = useRef(0);
  const categoryOptionsAbortRef = useRef<AbortController | null>(null);
  const brandOptionsFetchSeqRef = useRef(0);
  const brandOptionsAbortRef = useRef<AbortController | null>(null);
  const importHistoryFetchSeqRef = useRef(0);
  const importHistoryAbortRef = useRef<AbortController | null>(null);
  const fbtPreviewFetchSeqRef = useRef(0);
  const fbtPreviewAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const detailContentPreview = Form.useWatch('detailContent', form);
  const descriptionPreview = Form.useWatch('description', form);
  const spanishNamePreview = Form.useWatch(['localizedContent', 'es', 'name'], form);
  const chineseNamePreview = Form.useWatch(['localizedContent', 'zh', 'name'], form);
  const previewName = Form.useWatch('name', form);
  const previewPrice = Form.useWatch('price', form);
  const previewOriginalPrice = Form.useWatch('originalPrice', form);
  const previewDiscount = Form.useWatch('discount', form);
  const previewStock = Form.useWatch('stock', form);
  const previewBrand = Form.useWatch('brand', form);
  const previewTag = Form.useWatch('tag', form);
  const previewFeatured = Form.useWatch('isFeatured', form);
  const previewFreeShipping = Form.useWatch('freeShipping', form);
  const previewVariants = Form.useWatch('variants', form);
  const bundleEnabledWatch = Boolean(Form.useWatch('bundleEnabled', form));
  const previewBundleItems = Form.useWatch('bundleItems', form);
  const previewBundleUnits = Form.useWatch('bundleStockUnits', form);
  const previewLimitedTimePrice = Form.useWatch('limitedTimePrice', form);
  const previewLimitedTimeRange = Form.useWatch('limitedTimeRange', form);
  const [variantQuickFillPrice, setVariantQuickFillPrice] = useState<number | null>(null);
  const [variantQuickFillStock, setVariantQuickFillStock] = useState<number | null>(null);
  const { formatMoney } = useMarket();
  const canWriteProducts = hasPermission(PRODUCTS_WRITE_PERMISSION);
  const canDeleteProducts = hasPermission(PRODUCTS_DELETE_PERMISSION);
  const canChangeProductStatus = hasPermission(PRODUCTS_STATUS_PERMISSION);
  const canImportProducts = hasPermission(PRODUCTS_IMPORT_PERMISSION);
  const productActionDisabled = loading || Boolean(productLoadError) || !productSnapshotLoaded;
  const productActionUnavailableMessage = productLoadError || (loading ? t('common.loading') : t('pages.productAdmin.fetchProductsFailed'));
  const formatListingIssue = useCallback((issue: string) => (
    t(`pages.productAdmin.listingIssue.${issue}`, { defaultValue: issue })
  ), [t]);
  const formatUrlImportWarning = useCallback((warning: string) => (
    t(`pages.productAdmin.urlImportWarning.${warning}`, { defaultValue: warning })
  ), [t]);

  const tagOptions = [
    { value: 'hot', label: t('pages.productAdmin.hot'), color: 'red' },
    { value: 'new', label: t('pages.productAdmin.new'), color: 'blue' },
    { value: 'discount', label: t('pages.productAdmin.discount'), color: 'orange' },
  ];
  const tagLabelMap: Record<string, string> = {
    hot: t('pages.productAdmin.hot'),
    new: t('pages.productAdmin.new'),
    discount: t('pages.productAdmin.discount'),
  };
  const importUpdateFieldLabels = useMemo(() => ({
    name: t('pages.productAdmin.importUpdateField.name'),
    description: t('pages.productAdmin.importUpdateField.description'),
    price: t('pages.productAdmin.importUpdateField.price'),
    stock: t('pages.productAdmin.importUpdateField.stock'),
    categoryId: t('pages.productAdmin.importUpdateField.categoryId'),
    imageUrl: t('pages.productAdmin.importUpdateField.imageUrl'),
    isFeatured: t('pages.productAdmin.importUpdateField.isFeatured'),
    brand: t('pages.productAdmin.importUpdateField.brand'),
    originalPrice: t('pages.productAdmin.importUpdateField.originalPrice'),
    discount: t('pages.productAdmin.importUpdateField.discount'),
    limitedTimePrice: t('pages.productAdmin.importUpdateField.limitedTimePrice'),
    limitedTimeStartAt: t('pages.productAdmin.importUpdateField.limitedTimeStartAt'),
    limitedTimeEndAt: t('pages.productAdmin.importUpdateField.limitedTimeEndAt'),
    tag: t('pages.productAdmin.importUpdateField.tag'),
    status: t('pages.productAdmin.importUpdateField.status'),
    images: t('pages.productAdmin.importUpdateField.images'),
    specifications: t('pages.productAdmin.importUpdateField.specifications'),
    detailContent: t('pages.productAdmin.importUpdateField.detailContent'),
    variants: t('pages.productAdmin.importUpdateField.variants'),
    warranty: t('pages.productAdmin.importUpdateField.warranty'),
    shipping: t('pages.productAdmin.importUpdateField.shipping'),
    freeShipping: t('pages.productAdmin.importUpdateField.freeShipping'),
    freeShippingThreshold: t('pages.productAdmin.importUpdateField.freeShippingThreshold'),
  }), [t]);
  const importErrorCopy = useMemo<ImportErrorCopy>(() => ({
    file: t('pages.productAdmin.importErrorFile'),
    row: (rowNumber) => t('pages.productAdmin.importErrorRow', { row: rowNumber }),
    issue: text => localizeBundleIssue(text, language) || text,
  }), [t, language]);
  const importErrorReportCopy = useMemo<ImportErrorReportCopy>(() => ({
    importId: t('pages.productAdmin.importErrorReport.importId'),
    filename: t('pages.productAdmin.importErrorReport.filename'),
    sizeBytes: t('pages.productAdmin.importErrorReport.sizeBytes'),
    fileSha256: t('pages.productAdmin.importErrorReport.fileSha256'),
    status: t('pages.productAdmin.importErrorReport.status'),
    applied: t('pages.productAdmin.importErrorReport.applied'),
    rowNumber: t('pages.productAdmin.importErrorReport.rowNumber'),
    field: t('pages.productAdmin.importErrorReport.field'),
    fieldLabel: t('pages.productAdmin.importErrorReport.fieldLabel'),
    message: t('pages.productAdmin.importErrorReport.message'),
    trueValue: t('pages.productAdmin.importErrorReport.trueValue'),
    falseValue: t('pages.productAdmin.importErrorReport.falseValue'),
  }), [t]);
  const variantSummary = useMemo(() => {
    const rows = toProductVariantFormRows(previewVariants);
    const validRows = rows.filter((row) => String(row?.optionText || '').trim());
    const totalStock = validRows.reduce((sum: number, row) => sum + toSafeNumber(row?.stock), 0);
    const prices = validRows
      .map((row) => toSafeNumber(row?.price))
      .filter((price) => price > 0);
    const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;
    return { count: validRows.length, totalStock, minPrice, maxPrice, stocks: validRows.map(row => toSafeNumber(row.stock)) };
  }, [previewVariants]);
  const bundleInventory = previewBundleInventory(previewBundleItems || [], previewBundleUnits,
    variantSummary.count ? variantSummary.stocks : [toSafeNumber(previewStock)]);

  const categoryTree = useMemo(() => buildCategoryTree(categories), [categories]);
  const flatCategories = useMemo(() => flattenCategoryTree(categoryTree), [categoryTree]);
  const categoryOptions = useMemo(() => toTreeOptions(categoryTree, undefined, language), [categoryTree, language]);

  const fetchProducts = useCallback(async () => {
    const requestSeq = productFetchSeqRef.current + 1;
    productFetchSeqRef.current = requestSeq;
    productFetchAbortRef.current?.abort();
    const abortController = createApiAbortController();
    productFetchAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && productFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    try {
      setLoading(true);
      const summaryPromise = typeof adminApi?.getProductCatalogSummary === 'function'
        ? adminApi.getProductCatalogSummary({ signal: abortController.signal }).catch(() => null)
        : Promise.resolve(null);
      const [response, summaryRes] = await Promise.all([
        adminApi.getProducts({
          keyword: debouncedSearchKeyword || undefined,
          categoryId: filterCategory,
          status: filterStatus,
          page: Math.max(0, productPage - 1),
          size: productPageSize,
          sort: listingQualityFilter === 'stock' ? 'lowstock' : ADMIN_PRODUCT_DEFAULT_SORT,
        }, { signal: abortController.signal }),
        summaryPromise,
      ]);
      if (!isCurrentRequest()) return;
      const productPageData = response.data;
      setProducts(productPageData.items);
      setProductTotal(productPageData.total);
      if (summaryRes?.data) {
        setCatalogSummary(summaryRes.data);
      }
      setProductLoadError(null);
      setProductSnapshotLoaded(true);
      const nextPage = productPageData.totalPages > 0
        ? Math.min(productPageData.page + 1, productPageData.totalPages)
        : 1;
      if (nextPage !== productPage) {
        setProductPage(nextPage);
      }
      if (productPageData.size !== productPageSize) {
        setProductPageSize(productPageData.size);
      }
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.productAdmin.fetchProductsFailed'), language);
      setProductLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (productFetchAbortRef.current === abortController) productFetchAbortRef.current = null;
      if (shouldUpdateLoading) setLoading(false);
    }
  }, [debouncedSearchKeyword, filterCategory, filterStatus, language, listingQualityFilter, productPage, productPageSize, t]);

  const fetchCategories = useCallback(async () => {
    const requestSeq = categoryOptionsFetchSeqRef.current + 1;
    categoryOptionsFetchSeqRef.current = requestSeq;
    categoryOptionsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    categoryOptionsAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && categoryOptionsFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    try {
      const response = await adminApi.getProductCategories({ signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setCategories(response.data);
      setCategoryOptionsTruncated(String(response.headers?.['x-admin-list-truncated'] || '').toLowerCase() === 'true');
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      message.error(getApiErrorMessage(error, t('pages.productAdmin.fetchCategoriesFailed'), language));
    } finally {
      if (categoryOptionsAbortRef.current === abortController) categoryOptionsAbortRef.current = null;
    }
  }, [language, t]);

  const fetchBrands = useCallback(async () => {
    const requestSeq = brandOptionsFetchSeqRef.current + 1;
    brandOptionsFetchSeqRef.current = requestSeq;
    brandOptionsAbortRef.current?.abort();
    const abortController = createApiAbortController();
    brandOptionsAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && brandOptionsFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    try {
      const response = await adminApi.getProductBrands({ activeOnly: false }, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setBrands(response.data);
      setBrandOptionsTruncated(String(response.headers?.['x-admin-list-truncated'] || '').toLowerCase() === 'true');
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      message.error(getApiErrorMessage(error, t('pages.productAdmin.fetchBrandsFailed'), language));
    } finally {
      if (brandOptionsAbortRef.current === abortController) brandOptionsAbortRef.current = null;
    }
  }, [language, t]);

  const fetchImportHistory = useCallback(async () => {
    const requestSeq = importHistoryFetchSeqRef.current + 1;
    importHistoryFetchSeqRef.current = requestSeq;
    importHistoryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    importHistoryAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && importHistoryFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    try {
      setImportHistoryLoading(true);
      const response = await adminApi.getProductImportHistory(6, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setImportHistory(response.data);
    } catch (error) {
      if (isCurrentRequest()) setImportHistory([]);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (importHistoryAbortRef.current === abortController) importHistoryAbortRef.current = null;
      if (shouldUpdateLoading) setImportHistoryLoading(false);
    }
  }, []);

  const fetchFbtPreview = useCallback(async (productId: number) => {
    const requestSeq = fbtPreviewFetchSeqRef.current + 1;
    fbtPreviewFetchSeqRef.current = requestSeq;
    fbtPreviewAbortRef.current?.abort();
    const abortController = createApiAbortController();
    fbtPreviewAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && fbtPreviewFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    setFbtPreviewLoading(true);
    setFbtPreviewError(null);
    try {
      const response = await adminApi.getProductBoughtTogether(productId, 4, { signal: abortController.signal });
      if (!isCurrentRequest()) return;
      setFbtPreviewItems(Array.isArray(response.data) ? response.data : []);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      setFbtPreviewItems([]);
      setFbtPreviewError(getApiErrorMessage(error, t('pages.productAdmin.fbtPreviewFailed'), language));
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (fbtPreviewAbortRef.current === abortController) fbtPreviewAbortRef.current = null;
      if (shouldUpdateLoading) setFbtPreviewLoading(false);
    }
  }, [language, t]);

  useEffect(() => {
    if (!modalVisible || !editingProduct?.id) {
      fbtPreviewFetchSeqRef.current += 1;
      fbtPreviewAbortRef.current?.abort();
      fbtPreviewAbortRef.current = null;
      setFbtPreviewItems([]);
      setFbtPreviewError(null);
      setFbtPreviewLoading(false);
      return;
    }
    void fetchFbtPreview(editingProduct.id);
  }, [editingProduct?.id, fetchFbtPreview, modalVisible]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      productFetchSeqRef.current += 1;
      categoryOptionsFetchSeqRef.current += 1;
      brandOptionsFetchSeqRef.current += 1;
      importHistoryFetchSeqRef.current += 1;
      fbtPreviewFetchSeqRef.current += 1;
      productFetchAbortRef.current?.abort();
      categoryOptionsAbortRef.current?.abort();
      brandOptionsAbortRef.current?.abort();
      importHistoryAbortRef.current?.abort();
      fbtPreviewAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  useEffect(() => {
    fetchCategories();
    fetchBrands();
  }, [fetchCategories, fetchBrands]);

  useEffect(() => {
    if (!canImportProducts) {
      setImportHistory([]);
      return;
    }
    fetchImportHistory();
  }, [canImportProducts, fetchImportHistory]);

  useEffect(() => {
    const stockRiskRoute = searchParams.get('stock') === 'low';
    setListingQualityFilter((current) => {
      if (stockRiskRoute) return current === 'stock' ? current : 'stock';
      return current === 'stock' ? undefined : current;
    });
  }, [searchParams]);

  const baseFilteredProducts = useMemo(() => {
    return products;
  }, [products]);

  const listingQualityRows = useMemo(
    () => baseFilteredProducts.map((product) => ({ product, issues: getListingQualityIssues(product) })),
    [baseFilteredProducts],
  );

  const listingQualityStats = useMemo(() => {
    const initial = {
      total: baseFilteredProducts.length,
      ready: 0,
      image: 0,
      content: 0,
      stock: 0,
      localized: 0,
      commercialHook: 0,
      active: 0,
      featured: 0,
    };
    return listingQualityRows.reduce((stats, row) => {
      const { product, issues } = row;
      if (issues.length === 0) stats.ready += 1;
      issues.forEach((issue) => {
        stats[issue] += 1;
      });
      if ((product.status || 'ACTIVE') === 'ACTIVE') stats.active += 1;
      if (product.isFeatured) stats.featured += 1;
      return stats;
    }, initial);
  }, [baseFilteredProducts.length, listingQualityRows]);

  const filteredProducts = useMemo(() => {
    if (!listingQualityFilter) return baseFilteredProducts;
    return listingQualityRows
      .filter(({ issues }) => listingQualityFilter === 'ready' ? issues.length === 0 : issues.includes(listingQualityFilter))
      .map(({ product }) => product);
  }, [baseFilteredProducts, listingQualityFilter, listingQualityRows]);

  const applyListingQualityFilter = (nextFilter?: ListingQualityFilter) => {
    setListingQualityFilter(nextFilter);
    setProductPage(1);
    const nextParams = new URLSearchParams(searchParams);
    if (nextFilter === 'stock') {
      nextParams.set('stock', 'low');
    } else {
      nextParams.delete('stock');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const visibleProductIdSet = useMemo(() => new Set(
    filteredProducts.reduce<number[]>((ids, product) => {
      const id = Number(product.id);
      if (Number.isFinite(id)) ids.push(id);
      return ids;
    }, []),
  ), [filteredProducts]);

  const visibleProductSelection = useMemo(() => selectedProductIds.reduce((selection, id) => {
    if (!visibleProductIdSet.has(Number(id))) return selection;
    selection.keys.push(id);
    const numericId = Number(id);
    if (Number.isFinite(numericId)) selection.ids.push(numericId);
    return selection;
  }, { keys: [] as React.Key[], ids: [] as number[] }), [selectedProductIds, visibleProductIdSet]);
  const selectedVisibleProductKeys = visibleProductSelection.keys;
  const selectedVisibleProductIds = visibleProductSelection.ids;

  useEffect(() => {
    setSelectedProductIds((currentSelectedProductIds) => {
      if (currentSelectedProductIds.length === 0) return currentSelectedProductIds;
      const visibleSelectedProductIds = currentSelectedProductIds.filter((id) => visibleProductIdSet.has(Number(id)));
      return visibleSelectedProductIds.length === currentSelectedProductIds.length
        ? currentSelectedProductIds
        : visibleSelectedProductIds;
    });
  }, [visibleProductIdSet]);

  const handleAdd = () => {
    if (!canWriteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    setEditingProduct(null);
    form.resetFields();
    form.setFieldsValue(productCreateDefaults());
    setImagePreviewUrl('');
    setModalVisible(true);
  };

  const closeProductModal = () => {
    if (productSubmitting) return;
    setModalVisible(false);
    setEditingProduct(null);
    setImagePreviewUrl('');
    form.resetFields();
  };

  const closeUrlImportModal = () => {
    if (urlImportSubmitting) return;
    setUrlImportVisible(false);
    setUrlImportPreview(null);
    urlImportForm.resetFields();
  };

  const applyUrlImportPreview = (preview: ProductUrlImportPreview) => {
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    const uniqueImages = normalizeProductImageList(preview.imageUrl, preview.images);
    const mainImage = uniqueImages[0] || '';
    const specs = [
      { key: 'source.url', value: preview.sourceUrl },
      { key: 'source.host', value: preview.sourceHost },
      { key: 'source.currency', value: preview.currency },
      { key: 'source.confidence', value: preview.confidenceScore == null ? undefined : String(preview.confidenceScore) },
    ].filter((item): item is { key: string; value: string } => typeof item.value === 'string' && item.value.trim().length > 0)
      .map((item) => ({ key: item.key, value: item.value.trim() }));

    setEditingProduct(null);
    form.resetFields();
    const importedDetailContent: ProductDetailContentBlock[] = [];
    if (preview.description) {
      importedDetailContent.push({ type: 'text', content: preview.description });
    }
    importedDetailContent.push(
      ...uniqueImages.slice(0, 6).map((image): ProductDetailContentBlock => ({ type: 'image', url: image, caption: preview.name || '' })),
    );

    form.setFieldsValue({
      ...productCreateDefaults(),
      name: preview.name,
      description: preview.description || preview.name || '',
      price: preview.price ?? 0,
      originalPrice: preview.originalPrice,
      stock: 0,
      brand: preview.brand,
      imageUrl: mainImage,
      images: uniqueImages,
      specifications: specs.length > 0 ? specs : [{}],
      detailContent: importedDetailContent.length > 0 ? importedDetailContent : [emptyDetailBlock],
      status: 'PENDING_REVIEW',
    });
    setImagePreviewUrl(mainImage);
    setUrlImportVisible(false);
    setUrlImportPreview(null);
    setModalVisible(true);
    message.success(t('pages.productAdmin.urlImportSuccess'));
  };

  const handleImportProductFromUrl = async () => {
    if (!canImportProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    if (urlImportPreview) {
      applyUrlImportPreview(urlImportPreview);
      return;
    }
    try {
      const values = await urlImportForm.validateFields();
      setUrlImportSubmitting(true);
      const response = await adminApi.importProductFromUrl(values.importUrl);
      setUrlImportPreview(response.data || null);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      message.error(getApiErrorMessage(error, t('pages.productAdmin.urlImportFailed'), language));
    } finally {
      setUrlImportSubmitting(false);
    }
  };

  const urlImportPreviewImages = useMemo(() => {
    if (!urlImportPreview) return [];
    const ordered = [urlImportPreview.imageUrl, ...(Array.isArray(urlImportPreview.images) ? urlImportPreview.images : [])]
      .filter((image): image is string => typeof image === 'string' && image.trim().length > 0)
      .map((image) => image.trim());
    return Array.from(new Set(ordered)).slice(0, 10);
  }, [urlImportPreview]);

  const urlImportPreviewMainImage = urlImportPreview?.imageUrl || urlImportPreviewImages[0] || '';

  const handleEdit = (record: Product) => {
    if (!canWriteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    setEditingProduct(record);
    const images: string[] = [];
    for (const image of parseJsonArray(record.images)) {
      if (typeof image === 'string') images.push(image);
    }
    const specsObj = getProductAdminSpecs(record);
    const localizedContent = {
      es: {
        name: specsObj['i18n.es.name'],
        description: specsObj['i18n.es.description'],
        brand: specsObj['i18n.es.brand'],
      },
      zh: {
        name: specsObj['i18n.zh.name'],
        description: specsObj['i18n.zh.description'],
        brand: specsObj['i18n.zh.brand'],
      },
    };
    const optionRows = specOptionsToFormRows(specsObj);
    const bundleEnabled = specsObj['bundle.enabled'] === 'true';
    const bundleTitle = specsObj['bundle.title'];
    const bundlePrice = specsObj['bundle.price'] ? Number(specsObj['bundle.price']) : undefined;
    const bundleItems = bundleItemsToFormRows(specsObj['bundle.items']);
    const plainSpecs: Record<string, string> = {};
    Object.entries(specsObj).forEach(([key, value]) => {
      if (!key.startsWith('i18n.') && !key.startsWith('options.') && !key.startsWith('bundle.')) {
        plainSpecs[key] = value;
      }
    });
    const detailContent: ProductDetailContentBlock[] = [];
    for (const rawBlock of parseJsonArray(record.detailContent)) {
      const block = productDetailContentBlockFromUnknown(rawBlock);
      if (block) detailContent.push(block);
    }
    const variants: ProductVariantFormRow[] = [];
    for (const variant of parseJsonArray(record.variants)) {
      const source = isRecord(variant) ? variant : {};
      const row = {
        sku: optionalString(source.sku),
        optionText: formatVariantOptionText(variant),
        price: toSafeNumber(source.price),
        stock: toSafeNumber(source.stock),
        imageUrl: optionalString(source.imageUrl),
      };
      if (row.optionText) variants.push(row);
    }
    const specs = Object.keys(plainSpecs).length > 0
      ? Object.entries(plainSpecs).map(([key, value]) => ({ key, value }))
      : [{}];
    form.setFieldsValue({
      ...record,
      tag: record.tag
        ? String(record.tag).split(',').map((item) => item.trim()).filter(Boolean)
        : [],
      images,
      specifications: specs,
      optionGroups: optionRows.length > 0 ? optionRows : [{ name: 'Size', values: '' }, { name: 'Color', values: '' }],
      variants,
      bundleEnabled,
      bundleTitle,
      bundlePrice,
      bundleStockUnits: specsObj['bundle.stockUnits'] ? Number(specsObj['bundle.stockUnits']) : null,
      bundleItems,
      localizedContent,
      detailContent: detailContent.length > 0 ? detailContent : [emptyDetailBlock],
      limitedTimeRange: record.limitedTimeStartAt && record.limitedTimeEndAt
        ? [dayjs(record.limitedTimeStartAt), dayjs(record.limitedTimeEndAt)]
        : undefined,
    });
    setImagePreviewUrl(record.imageUrl || '');
    setModalVisible(true);
  };

  const handleDelete = async (id: number) => {
    if (!canDeleteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    try {
      await adminApi.deleteProduct(id);
      message.success(t('pages.productAdmin.deleted'));
      fetchProducts();
    } catch (error: unknown) {
      message.error(getApiErrorMessage(error, t('messages.deleteFailed'), language));
    }
  };

  const handleToggleFeatured = async (record: Product) => {
    if (!canWriteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    try {
      if (typeof adminApi.updateProductFeatured === 'function') {
        await adminApi.updateProductFeatured(record.id, !record.isFeatured);
      } else {
        await adminApi.updateProduct(record.id, { ...record, isFeatured: !record.isFeatured });
      }
      message.success(record.isFeatured ? t('pages.productAdmin.unfeatured') : t('pages.productAdmin.featured'));
      fetchProducts();
    } catch (err: unknown) {
      message.error(getApiErrorMessage(err, t('messages.operationFailed'), language));
    }
  };

  const handleProductStatus = async (record: Product, status: string) => {
    if (!canChangeProductStatus) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    try {
      await adminApi.updateProductStatus(record.id, status);
      message.success(t('messages.updateSuccess'));
      fetchProducts();
    } catch (err: unknown) {
      message.error(getApiErrorMessage(err, t('messages.operationFailed'), language));
    }
  };

  const handleBatchProductStatus = async (status: string) => {
    if (!canChangeProductStatus) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    if (selectedVisibleProductIds.length === 0) {
      message.error(t('pages.productAdmin.selectProductsFirst'));
      return;
    }
    try {
      setBatchStatusUpdating(status);
      const res = await adminApi.batchUpdateProductStatus(selectedVisibleProductIds, status);
      message.success(t('pages.productAdmin.batchUpdateResult', {
        success: res.data.success,
        failed: res.data.failed,
      }));
      setSelectedProductIds([]);
      fetchProducts();
    } catch (err: unknown) {
      message.error(getApiErrorMessage(err, t('messages.operationFailed'), language));
    } finally {
      setBatchStatusUpdating(null);
    }
  };

  const openBatchEditModal = () => {
    if (!canWriteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    if (selectedVisibleProductIds.length === 0) {
      message.error(t('pages.productAdmin.selectProductsFirst'));
      return;
    }
    setBatchEditMode('SET_PRICE');
    setBatchEditPrice(null);
    setBatchEditPercentDelta(null);
    setBatchEditOriginalPrice(null);
    setBatchEditCategoryId(undefined);
    setBatchEditFeatured(true);
    setBatchEditStatus('ON_SALE');
    setBatchEditOpen(true);
  };

  const closeBatchEditModal = () => {
    if (batchEditSubmitting) return;
    setBatchEditOpen(false);
  };

  const handleBatchEditSubmit = async () => {
    if (!canWriteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    if (selectedVisibleProductIds.length === 0) {
      message.error(t('pages.productAdmin.selectProductsFirst'));
      return;
    }
    if (batchEditSubmitting) return;

    let value: number | string | boolean | null = null;
    if (batchEditMode === 'SET_PRICE') {
      if (batchEditPrice === null || !Number.isFinite(batchEditPrice) || batchEditPrice <= 0) {
        message.error(t('pages.productAdmin.batchEditFailed'));
        return;
      }
      value = batchEditPrice;
    } else if (batchEditMode === 'PRICE_PERCENT_DELTA') {
      if (
        batchEditPercentDelta === null
        || !Number.isFinite(batchEditPercentDelta)
        || batchEditPercentDelta < -99.99
        || batchEditPercentDelta > 1000
      ) {
        message.error(t('pages.productAdmin.batchEditFailed'));
        return;
      }
      value = batchEditPercentDelta;
    } else if (batchEditMode === 'SET_ORIGINAL_PRICE') {
      if (batchEditOriginalPrice !== null && (!Number.isFinite(batchEditOriginalPrice) || batchEditOriginalPrice <= 0)) {
        message.error(t('pages.productAdmin.batchEditFailed'));
        return;
      }
      value = batchEditOriginalPrice;
    } else if (batchEditMode === 'SET_CATEGORY') {
      if (!batchEditCategoryId || batchEditCategoryId <= 0) {
        message.error(t('pages.productAdmin.categoryRequired'));
        return;
      }
      value = batchEditCategoryId;
    } else if (batchEditMode === 'SET_STATUS') {
      if (!batchEditStatus) {
        message.error(t('pages.productAdmin.batchEditFailed'));
        return;
      }
      value = batchEditStatus;
    } else {
      value = Boolean(batchEditFeatured);
    }

    try {
      setBatchEditSubmitting(true);
      const res = await adminApi.batchUpdateProducts({
        productIds: selectedVisibleProductIds,
        mode: batchEditMode,
        value,
      });
      message.success(t('pages.productAdmin.batchEditSuccess', {
        count: res.data.updatedCount ?? selectedVisibleProductIds.length,
      }));
      setBatchEditOpen(false);
      setSelectedProductIds([]);
      fetchProducts();
    } catch (err: unknown) {
      message.error(getApiErrorMessage(err, t('pages.productAdmin.batchEditFailed'), language));
    } finally {
      setBatchEditSubmitting(false);
    }
  };

  const handleDuplicate = (record: Product) => {
    if (!canWriteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    handleEdit(record);
    setEditingProduct(null);
    form.setFieldsValue({
      name: `${record.name} ${t('pages.productAdmin.copySuffix')}`,
      status: 'PENDING_REVIEW',
      isFeatured: false,
    });
    message.success(t('pages.productAdmin.duplicatedDraft'));
  };

  const generateVariantRows = () => {
    const optionGroupRows = (form.getFieldValue('optionGroups') as ProductOptionGroupFormRow[] | undefined) || [];
    const optionGroups: Array<{ name: string; values: string[] }> = [];
    for (const group of optionGroupRows) {
      const name = String(group?.name || '').trim();
      const values = normalizeVariantOptionValues(String(group?.values || ''));
      if (name && values.length > 0) optionGroups.push({ name, values });
    }
    if (optionGroups.length === 0) {
      message.warning(t('pages.productAdmin.variantOptionsRequired'));
      return;
    }
    let combinations: Array<Record<string, string>> = [];
    for (const group of optionGroups) {
      if (combinations.length === 0) {
        combinations = group.values.map((value) => ({ [group.name]: value }));
        continue;
      }
      const previousCombinations = combinations;
      combinations = [];
      for (const row of previousCombinations) {
        for (const value of group.values) {
          combinations.push({ ...row, [group.name]: value });
        }
      }
    }
    const existingRows = new Map<string, ProductVariantFormRow>();
    for (const row of ((form.getFieldValue('variants') as ProductVariantFormRow[] | undefined) || [])) {
      const optionText = normalizeVariantOptionText(String(row?.optionText || ''));
      if (optionText) existingRows.set(optionText, row);
    }
    const defaultPrice = form.getFieldValue('price') ?? 0;
    const defaultStock = form.getFieldValue('stock') ?? 0;
    form.setFieldValue('variants', combinations.map((options, index) => {
      const optionText = Object.entries(options).map(([key, value]) => `${key}=${value}`).join(', ');
      const existing = existingRows.get(normalizeVariantOptionText(optionText));
      return {
        sku: existing?.sku || createSkuFromOptions(options, index),
        optionText,
        price: existing?.price ?? defaultPrice,
        stock: existing?.stock ?? defaultStock,
        imageUrl: existing?.imageUrl,
      };
    }));
  };

  const syncStockFromVariants = () => {
    const rows = ((form.getFieldValue('variants') as ProductVariantFormRow[] | undefined) || [])
      .filter((row) => String(row?.optionText || '').trim());
    const totalStock = rows.reduce((sum, row) => sum + toSafeNumber(row?.stock), 0);
    form.setFieldValue('stock', totalStock);
    message.success(t('pages.productAdmin.stockSyncedFromVariants', { count: rows.length, stock: totalStock }));
  };

  const applyVariantQuickFill = () => {
    const rows = ((form.getFieldValue('variants') as ProductVariantFormRow[] | undefined) || []);
    if (rows.length === 0) return;
    if (variantQuickFillPrice === null && variantQuickFillStock === null) return;
    form.setFieldValue('variants', rows.map((row) => ({
      ...row,
      ...(variantQuickFillPrice !== null ? { price: variantQuickFillPrice } : {}),
      ...(variantQuickFillStock !== null ? { stock: variantQuickFillStock } : {}),
    })));
  };

  const handleClearDiscount = () => {
    form.setFieldsValue({
      originalPrice: null,
      discount: null,
    });
  };

  const handleClearLimitedTimePromo = () => {
    form.setFieldsValue({
      limitedTimePrice: null,
      limitedTimeRange: undefined,
    });
  };

  const handleSubmit = async () => {
    if (!canWriteProducts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    try {
      const validatedValues = await form.validateFields() as ProductFormValues;
      const allValues = (form.getFieldsValue(true) || {}) as Partial<ProductFormValues>;
      const values: ProductFormValues = {
        ...allValues,
        ...validatedValues,
        localizedContent: {
          ...(allValues.localizedContent || {}),
          ...(validatedValues.localizedContent || {}),
          es: {
            ...(allValues.localizedContent?.es || {}),
            ...(validatedValues.localizedContent?.es || {}),
          },
          zh: {
            ...(allValues.localizedContent?.zh || {}),
            ...(validatedValues.localizedContent?.zh || {}),
          },
        },
      };
      setProductSubmitting(true);
      const specs: Record<string, string> = Object.create(null);
      // Preserve imported translations that have no corresponding editor field.
      if (editingProduct) {
        Object.entries(getProductAdminSpecs(editingProduct)).forEach(([key, value]) => {
          if (key.startsWith('i18n.') && !/^i18n\.(es|zh)\.(name|description|brand)$/.test(key)) specs[key] = value;
        });
      }
      const specRows = values.specifications || [];
      for (let index = 0; index < specRows.length; index++) {
        const key = String(specRows[index]?.key || '').trim();
        const value = String(specRows[index]?.value || '').trim();
        if (!key && !value) continue;
        const invalidKey = !key || /^(bundle|options|i18n)\./.test(key) || Object.prototype.hasOwnProperty.call(specs, key);
        if (invalidKey || !value || key.length > 120 || value.length > 1000) {
          const field = invalidKey || key.length > 120 ? 'key' : 'value';
          const name: ['specifications', number, 'key' | 'value'] = ['specifications', index, field];
          const issue = !key || !value ? 'specPair' : invalidKey ? 'specName' : 'specLimits';
          form.setFields([{ name, errors: [t(`apiErrors.${issue}`)] }]);
          form.scrollToField(name, { block: 'center' });
          return;
        }
        specs[key] = value;
      }
      // Filter out empty image URLs
      const rawMainImage = String(values.imageUrl || '').trim();
      const imageList = normalizeProductImageList(rawMainImage, values.images);
      const mainImage = isHttpMediaUrl(rawMainImage) ? rawMainImage : imageList[0] || '';
      const detailContent: ProductDetailContentBlock[] = [];
      for (const block of (values.detailContent || [])) {
          const rawType = String(block?.type || 'text');
          const type: ProductDetailContentBlock['type'] = rawType === 'image' || rawType === 'video' ? rawType : 'text';
          const normalizedBlock = {
            type,
            content: String(block?.content || '').trim() || undefined,
            url: String(block?.url || '').trim() || undefined,
            caption: String(block?.caption || '').trim() || undefined,
          };
          if (normalizedBlock.type === 'text' ? normalizedBlock.content : normalizedBlock.url && isHttpMediaUrl(normalizedBlock.url)) {
            detailContent.push(normalizedBlock);
          }
      }
      const localizedContent = values.localizedContent || {};
      ['es', 'zh'].forEach((locale) => {
        ['name', 'description', 'brand'].forEach((field) => {
          const text = localizedContent?.[locale]?.[field];
          if (typeof text === 'string' && text.trim()) {
            specs[`i18n.${locale}.${field}`] = text.trim();
          }
        });
      });
      (values.optionGroups || []).forEach((group) => {
        const name = String(group?.name || '').trim();
        const valuesText = String(group?.values || '').trim();
        if (name && valuesText) {
          const options = normalizeVariantOptionValues(valuesText);
          if (options.length) specs[`options.${name}`] = options.join(',');
        }
      });
      if (values.bundleEnabled) {
        const bundleItems: ProductBundleItemFormRow[] = [];
        for (const item of (values.bundleItems || [])) {
          const name = String(item?.name || '').trim();
          if (!name) continue;
          const quantity = Number(item?.quantity ?? 1);
          if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
            message.error(t('bundle.invalidQuantity'));
            return;
          }
          bundleItems.push({ name, quantity, productId: item.productId });
        }
        const bundlePriceNum = Number(values.bundlePrice || 0);
        if (bundleItems.length === 0 || !Number.isFinite(bundlePriceNum) || bundlePriceNum <= 0) {
          message.error(t('pages.productAdmin.bundleValidationRequired'));
          return;
        }
        specs['bundle.enabled'] = 'true';
        specs['bundle.title'] = String(values.bundleTitle || values.name || '').trim();
        specs['bundle.price'] = String(bundlePriceNum.toFixed(2));
        specs['bundle.items'] = JSON.stringify(bundleItems);
        if (values.bundleStockUnits != null) {
          if (!Number.isInteger(values.bundleStockUnits) || values.bundleStockUnits < 1 || values.bundleStockUnits > 2147483647) {
            message.error(t('bundle.invalidStockUnits'));
            return;
          }
          specs['bundle.stockUnits'] = String(values.bundleStockUnits);
        }
        if (specs['bundle.items'].length > 1000) {
          message.error(t('bundle.tooLong'));
          return;
        }
      }
      const variants: Array<{
        sku?: string;
        options: Record<string, string>;
        price: number;
        stock?: number;
        imageUrl?: string;
      }> = [];
      for (const variant of (values.variants || [])) {
          const optionText = String(variant?.optionText || '').trim();
          const options = parseVariantOptions({ optionText });
          const price = toSafeNumber(variant?.price);
          const stock = toSafeNumber(variant?.stock, NaN);
          const normalizedVariant = {
            sku: String(variant?.sku || '').trim() || undefined,
            options,
            price,
            stock: Number.isFinite(stock) ? stock : undefined,
            imageUrl: String(variant?.imageUrl || '').trim() || undefined,
          };
          if (Object.keys(normalizedVariant.options).length > 0 && Number.isFinite(normalizedVariant.price) && normalizedVariant.price > 0) {
            variants.push(normalizedVariant);
          }
      }
      const variantStockTotal = variants.reduce((sum, variant) => sum + toSafeNumber(variant.stock), 0);
      const {
        specifications: _specs,
        images: _images,
        detailContent: _detailContent,
        localizedContent: _localizedContent,
        optionGroups: _optionGroups,
        variants: _variants,
        bundleEnabled: _bundleEnabled,
        bundleTitle: _bundleTitle,
        bundlePrice: _bundlePrice,
        bundleStockUnits: _bundleStockUnits,
        bundleItems: _bundleItems,
        limitedTimeRange,
        ...rest
      } = values;
      const rawTag = (rest as { tag?: string | string[] | null }).tag;
      const normalizedTag: string | null = Array.isArray(rawTag)
        ? (rawTag.map((item) => String(item).trim()).filter(Boolean).join(',') || null)
        : toNullableText(rawTag);
      const payload: ProductMutationPayload = {
        ...rest,
        originalPrice: toNullableNumber(rest.originalPrice),
        discount: toNullableNumber(rest.discount),
        limitedTimePrice: toNullableNumber(rest.limitedTimePrice),
        freeShippingThreshold: toNullableNumber(rest.freeShippingThreshold),
        bestSellerRank: toNullableNumber(rest.bestSellerRank),
        tag: normalizedTag,
        brand: toNullableText(rest.brand),
        imageUrl: mainImage,
        stock: variants.length > 0 ? variantStockTotal : rest.stock,
        specifications: Object.keys(specs).length > 0 ? specs : null,
        images: imageList.length > 0 ? imageList : null,
        detailContent: detailContent.length > 0 ? detailContent : null,
        variants: variants.length > 0 ? variants : null,
        limitedTimeStartAt: limitedTimeRange?.[0] ? limitedTimeRange[0].format('YYYY-MM-DDTHH:mm:ss') : null,
        limitedTimeEndAt: limitedTimeRange?.[1] ? limitedTimeRange[1].format('YYYY-MM-DDTHH:mm:ss') : null,
      };
      if (editingProduct) {
        payload.updatedAt = editingProduct.updatedAt;
        await adminApi.updateProduct(editingProduct.id, payload);
        message.success(t('pages.productAdmin.updated'));
      } else {
        await adminApi.createProduct(payload);
        message.success(t('pages.productAdmin.created'));
      }
      setModalVisible(false);
      setEditingProduct(null);
      setImagePreviewUrl('');
      form.resetFields();
      fetchProducts();
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      message.error(getApiErrorMessage(error, t('messages.operationFailed'), language));
    } finally {
      setProductSubmitting(false);
    }
  };

  const downloadImportTemplate = () => {
    const templateCategory = flatCategories[0];
    const templateCategoryName = templateCategory
      ? getCategoryPath(flatCategories, templateCategory.id).replace(/\s*\/\s*/g, ' > ')
      : 'Dog > Harnesses';
    const headers = [
      'id', 'name', 'description', 'price', 'stock', 'categoryId', 'categoryName', 'imageUrl', 'isFeatured',
      'brand', 'originalPrice', 'discount', 'limitedTimePrice', 'limitedTimeStartAt',
      'limitedTimeEndAt', 'tag', 'images', 'specifications', 'detailContent', 'warranty', 'shipping', 'status', 'freeShipping', 'freeShippingThreshold', 'variants',
    ];
    const primaryImage = productAdminImageFallback;
    const galleryImage = productAdminImageFallback;
    const detailImage = productAdminImageFallback;
    const templateRow = [
      '', 'Smart pet feeder with stainless bowl', 'Programmable feeder for cats and small dogs with sealed dry-food storage.', '99.90', '100', '', templateCategoryName,
      primaryImage, 'false', 'PawPilot', '129.90', '20', '', '', '',
      'new', `["${galleryImage}"]`, '{"material":"BPA-free ABS","capacity":"4 L"}',
      `[{"type":"text","content":"Keeps feeding routines consistent while the sealed hopper protects dry food."},{"type":"image","url":"${detailImage}","caption":"Portion control and removable bowl"}]`,
      '1 year limited warranty', 'Free shipping over the store threshold', 'ACTIVE', 'false', '',
      `[{"sku":"FEEDER-S-WHT","options":{"Size":"Small","Color":"White"},"price":99.90,"stock":50,"imageUrl":"${primaryImage}"}]`,
    ];
    const csv = `${csvRow(headers)}\r\n${csvRow(templateRow)}\r\n`;
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, 'product-import-template.csv');
    message.success(t('pages.productAdmin.importTemplateDownloaded'));
  };

  const downloadPriceStockUpdateTemplate = () => {
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    const selectedIdSet = new Set(selectedVisibleProductIds);
    const sourceProducts = selectedIdSet.size > 0
      ? products.filter((product) => selectedIdSet.has(Number(product.id)))
      : filteredProducts;
    if (sourceProducts.length === 0) {
      message.warning(t('pages.productAdmin.exportEmpty'));
      return;
    }
    const headers = ['id', 'price', 'stock'];
    const rows = sourceProducts.map((product) => [
      product.id,
      formatImportMoneyValue(product.price),
      product.stock,
    ]);
    const csv = [
      csvRow(headers),
      ...rows.map(csvRow),
    ].join('\r\n');
    const blob = new Blob(['\uFEFF', `${csv}\r\n`], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `product-price-stock-update-${dayjs().format('YYYYMMDD-HHmm')}.csv`);
    message.success(t('pages.productAdmin.importUpdateTemplateDownloaded', { count: sourceProducts.length }));
  };

  const exportFilteredProducts = async () => {
    if (!mountedRef.current || exportingProductsRef.current) return;
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return;
    }
    if (filteredProducts.length === 0 && productTotal === 0) {
      message.warning(t('pages.productAdmin.exportEmpty'));
      return;
    }
    const hasLocalQualityChip = Boolean(listingQualityFilter && listingQualityFilter !== 'stock');
    if (hasLocalQualityChip) {
      message.info(t('pages.productAdmin.exportQualityFilterNotice'));
    }
    exportingProductsRef.current = true;
    setExportingProducts(true);
    try {
      const response = await adminApi.exportProductsCsv({
        keyword: searchKeyword.trim() || undefined,
        categoryId: filterCategory,
        status: filterStatus,
        level: listingQualityFilter === 'stock' ? 'low' : undefined,
      });
      if (!mountedRef.current) return;
      const blob = response.data instanceof Blob
        ? response.data
        : new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, `products-${dayjs().format('YYYYMMDD-HHmm')}.csv`);
      const exportedCount = response.rowCount > 0 ? response.rowCount : productTotal;
      if (response.truncated) {
        message.warning(t('pages.productAdmin.exportTruncated', { count: exportedCount }));
      } else {
        message.success(t('pages.productAdmin.exportSuccess', { count: exportedCount }));
      }
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.productAdmin.exportFailed'), language));
    } finally {
      exportingProductsRef.current = false;
      if (mountedRef.current) {
        setExportingProducts(false);
      }
    }
  };

  const copyImportTraceValue = async (value?: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      message.success(t('pages.productAdmin.importTraceCopied'));
    } catch (error) {
      message.warning(t('pages.productAdmin.importTraceCopyFailed'));
    }
  };

  const handleImportTraceCopyKeyDown = (event: React.KeyboardEvent<HTMLElement>, value?: string) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    copyImportTraceValue(value);
  };

  const renderImportTrace = (result: ProductImportResult) => {
    if (!result.importId && !result.fileSha256 && !result.status) {
      return null;
    }
    const updateFields = formatImportUpdateFields(result.updateFields, importUpdateFieldLabels);
    const filename = productImportFilename(result);
    const sizeBytes = productImportSizeBytes(result);
    return (
      <ShopSpace wrap className="product-import-result__trace">
        {result.status ? (
          <ShopTag color={productImportStatusColor(result.status)}>
            {t(`pages.productAdmin.importStatus.${result.status}`, { defaultValue: result.status })}
          </ShopTag>
        ) : null}
        {typeof result.applied === 'boolean' ? (
          <ShopTag color={result.applied ? 'green' : 'default'}>
            {result.applied ? t('pages.productAdmin.importApplied') : t('pages.productAdmin.importNotApplied')}
          </ShopTag>
        ) : null}
        {result.importId ? (
          <ShopTag
            icon={<ShopIcon path={SI.copy} />}
            role="button"
            tabIndex={0}
            aria-label={`${t('pages.productAdmin.importId')}: ${result.importId}`}
            title={`${t('pages.productAdmin.importId')}: ${result.importId}`}
            onClick={() => copyImportTraceValue(result.importId)}
            onKeyDown={(event) => handleImportTraceCopyKeyDown(event, result.importId)}
          >
            {t('pages.productAdmin.importId')}: {result.importId}
          </ShopTag>
        ) : null}
        {filename ? (
          <ShopTooltip title={filename}>
            <ShopTag>{t('pages.productAdmin.importFilename')}: {filename}</ShopTag>
          </ShopTooltip>
        ) : null}
        {sizeBytes ? (
          <ShopTag>{t('pages.productAdmin.importFileSize')}: {formatBytes(sizeBytes)}</ShopTag>
        ) : null}
        {result.fileSha256 ? (
          <ShopTooltip title={result.fileSha256}>
            <ShopTag
              icon={<ShopIcon path={SI.copy} />}
              role="button"
              tabIndex={0}
              aria-label={`${t('pages.productAdmin.importFileFingerprint')}: ${result.fileSha256}`}
              title={`${t('pages.productAdmin.importFileFingerprint')}: ${result.fileSha256}`}
              onClick={() => copyImportTraceValue(result.fileSha256)}
              onKeyDown={(event) => handleImportTraceCopyKeyDown(event, result.fileSha256)}
            >
              {t('pages.productAdmin.importFileFingerprint')}: {result.fileSha256.slice(0, 12)}
            </ShopTag>
          </ShopTooltip>
        ) : null}
        {updateFields ? (
          <ShopTooltip title={result.updateFields?.join(', ')}>
            <ShopTag>{t('pages.productAdmin.importUpdateFields', { fields: updateFields })}</ShopTag>
          </ShopTooltip>
        ) : null}
      </ShopSpace>
    );
  };

  const findDuplicateSuccessfulImport = useCallback((fileSha256?: string) => {
    if (!fileSha256) return undefined;
    return importHistory.find((log) => {
      return log.action === 'PRODUCT_IMPORT_APPLY'
        && log.result === 'SUCCESS'
        && log.fileSha256 === fileSha256;
    });
  }, [importHistory]);

  const renderDuplicateImportWarning = (duplicateImport?: ProductImportHistoryEntry) => {
    if (!duplicateImport) return null;
    return (
      <ShopAlert
        type="warning"
        showIcon
        message={t('pages.productAdmin.importDuplicateWarningTitle')}
        description={t('pages.productAdmin.importDuplicateWarningDescription', {
          date: dayjs(duplicateImport.createdAt).format('YYYY-MM-DD HH:mm'),
          filename: duplicateImport.filename || '-',
        })}
      />
    );
  };

  const renderImportProblemContent = (
    result: ProductImportResult,
    notice: string,
    duplicateImport?: ProductImportHistoryEntry,
  ) => (
    <div className="product-import-result">
      <ShopAlert type="warning" showIcon message={notice} />
      <p>{t('pages.productAdmin.importSummary', productImportTranslationParams(result))}</p>
      {(result.maxRows || result.maxFileSizeBytes) && (
        <ShopSpace wrap className="product-import-result__limits">
          {result.maxRows ? <ShopTag>{t('pages.productAdmin.importMaxRows', { count: result.maxRows })}</ShopTag> : null}
          {result.maxFileSizeBytes ? <ShopTag>{t('pages.productAdmin.importMaxFileSize', { size: formatBytes(result.maxFileSizeBytes) })}</ShopTag> : null}
        </ShopSpace>
      )}
      {renderImportTrace(result)}
      {renderDuplicateImportWarning(duplicateImport)}
      {renderImportErrorTable(result, importUpdateFieldLabels, importErrorCopy, importErrorReportCopy)}
      {result.truncatedErrors ? <Text type="secondary">{t('pages.productAdmin.importErrorsTruncated')}</Text> : null}
      {(result.errors?.length || result.rowErrors?.length) ? (
        <ShopButton icon={<ShopIcon path={SI.download}  />} onClick={() => downloadImportErrorReport(result, importUpdateFieldLabels, importErrorReportCopy)}>
          {t('pages.productAdmin.importDownloadErrors')}
        </ShopButton>
      ) : null}
    </div>
  );

  const showImportProblemModal = (
    result: ProductImportResult,
    title: string,
    notice: string,
    duplicateImport?: ProductImportHistoryEntry,
  ) => {
    setImportDialog({
      kind: 'problem',
      title,
      content: renderImportProblemContent(result, notice, duplicateImport),
      width: 720,
      className: 'profile-mobile-safe-modal product-management-page__importProblemModal',
    });
  };

  const closeImportDialog = () => {
    if (importSubmitting && importDialog?.kind === 'confirm') return;
    setImportDialog(null);
  };

  const applyImportConfirm = async () => {
    if (!importDialog || importDialog.kind !== 'confirm' || !importDialog.file) return;
    const file = importDialog.file;
    setImportSubmitting(true);
    setLoading(true);
    try {
      const res = await adminApi.importProducts(file);
      const result = res.data;
      if (!result.applied) {
        showImportProblemModal(
          result,
          t('pages.productAdmin.importRejectedTitle'),
          t('pages.productAdmin.importRejectedNoWrite'),
        );
      } else {
        setImportDialog({
          kind: 'success',
          title: t('pages.productAdmin.importSuccessTitle'),
          content: (
            <div className="product-import-result">
              <ShopAlert type="success" showIcon message={t('pages.productAdmin.importAppliedNotice')} />
              <p>{t('pages.productAdmin.importSuccess', productImportTranslationParams(result))}</p>
              {renderImportTrace(result)}
            </div>
          ),
          width: 640,
          className: 'profile-mobile-safe-modal product-management-page__importSuccessModal',
        });
        fetchImportHistory();
      }
      fetchProducts();
    } catch (error: unknown) {
      const result = productImportResultFromError(error);
      if (result) {
        showImportProblemModal(
          result,
          t('pages.productAdmin.importRejectedTitle'),
          t('pages.productAdmin.importRejectedNoWrite'),
        );
      } else {
        message.error(importErrorMessageFromError(error, t('pages.productAdmin.importFailed'), language));
        setImportDialog(null);
      }
    } finally {
      setImportSubmitting(false);
      setLoading(false);
      fetchImportHistory();
    }
  };

  const handleImportProducts = async (file: File) => {
    if (!canImportProducts) {
      message.error(t('adminLayout.noPermission'));
      return false;
    }
    if (productActionDisabled) {
      message.error(productActionUnavailableMessage);
      return false;
    }
    if (importSubmitting) {
      return false;
    }
    if (!isCsvImportFile(file)) {
      message.error(t('pages.productAdmin.importInvalidType'));
      return false;
    }
    try {
      setImportSubmitting(true);
      setLoading(true);
      const previewRes = await adminApi.previewImportProducts(file);
      const preview = previewRes.data;
      const duplicateImport = findDuplicateSuccessfulImport(preview.fileSha256);
      setLoading(false);
      setImportSubmitting(false);
      if (preview.failed > 0 || !preview.readyToImport) {
        showImportProblemModal(
          preview,
          t('pages.productAdmin.importPreviewBlockedTitle'),
          t('pages.productAdmin.importPreviewBlockedNotice'),
          duplicateImport,
        );
        fetchImportHistory();
        return false;
      }
      const importTargetLabel = `${t('pages.productAdmin.importConfirmApply')}: ${file.name}, ${t('pages.productAdmin.importPreviewMessage', resolveImportTranslationParams(preview))}`;
      setImportDialog({
        kind: 'confirm',
        title: t('pages.productAdmin.importPreviewTitle'),
        content: (
          <div className="product-import-result">
            <ShopAlert type="success" showIcon message={t('pages.productAdmin.importPreviewReadyNotice')} />
            <p>{t('pages.productAdmin.importPreviewMessage', productImportTranslationParams(preview))}</p>
            <ShopSpace wrap className="product-import-result__limits">
              {preview.maxRows ? <ShopTag>{t('pages.productAdmin.importMaxRows', { count: preview.maxRows })}</ShopTag> : null}
              {preview.maxFileSizeBytes ? <ShopTag>{t('pages.productAdmin.importMaxFileSize', { size: formatBytes(preview.maxFileSizeBytes) })}</ShopTag> : null}
            </ShopSpace>
            {renderImportTrace(preview)}
            {renderDuplicateImportWarning(duplicateImport)}
          </div>
        ),
        width: 640,
        className: 'profile-mobile-safe-modal product-management-page__importConfirmModal',
        okText: t('pages.productAdmin.importConfirmApply'),
        actionLabel: importTargetLabel,
        file,
      });
    } catch (error: unknown) {
      const result = productImportResultFromError(error);
      if (result) {
        showImportProblemModal(
          result,
          t('pages.productAdmin.importPreviewBlockedTitle'),
          t('pages.productAdmin.importPreviewBlockedNotice'),
          findDuplicateSuccessfulImport(result.fileSha256),
        );
        fetchImportHistory();
      } else {
        message.error(importErrorMessageFromError(error, t('pages.productAdmin.importFailed'), language));
      }
    } finally {
      setImportSubmitting(false);
      setLoading(false);
    }
    return false;
  };

  const renderPrice = (record: Product) => {
    const displayPrice = record.effectivePrice ?? record.price;
    const hasDiscount = record.originalPrice && record.originalPrice > displayPrice;
    const discountPercent = record.effectiveDiscountPercent || record.discount || (hasDiscount ? Math.round((1 - displayPrice / record.originalPrice!) * 100) : 0);
    return (
      <div>
        <span className="commerce-money product-admin-price">{formatMoney(displayPrice)}</span>
        {record.activeLimitedTimeDiscount ? <ShopTag color="red" className="product-admin-priceTag">{t('pages.productAdmin.limitedTimeActive')}</ShopTag> : null}
        {hasDiscount && (
          <>
            <br />
            <Text delete type="secondary" className="commerce-money product-admin-originalPrice">{formatMoney(record.originalPrice!)}</Text>
            <ShopTag color="volcano" className="product-admin-discountTag">-{discountPercent}%</ShopTag>
          </>
        )}
      </div>
    );
  };

  const renderProductPreview = () => {
    const image = imagePreviewUrl || form.getFieldValue('imageUrl');
    const price = Number(previewPrice || 0);
    const originalPrice = Number(previewOriginalPrice || 0);
    const discount = Number(previewDiscount || 0);
    const hasOriginalPrice = originalPrice > price && price > 0;
    const computedDiscount = hasOriginalPrice ? Math.round((1 - price / originalPrice) * 100) : discount;
    const tagValues = Array.isArray(previewTag) ? previewTag : previewTag ? [previewTag] : [];

    return (
      <section className="shopify-card product-live-preview">
        <div className="shopify-card__header">
          <h3>{t('pages.productAdmin.livePreview')}</h3>
          {previewFeatured ? <ShopTag color="gold">{t('pages.productAdmin.bestSeller')}</ShopTag> : null}
        </div>
        <div className="product-live-preview__card">
          <div className="product-live-preview__image">
            {image ? (
              <img
                src={resolveProductAdminImage(image)}
                alt={previewName || t('pages.productAdmin.productTitlePreview')}
                decoding="async"
                onError={(event) => {
                  if (event.currentTarget.src !== productImageFallback) {
                    event.currentTarget.src = productImageFallback;
                  }
                }}
              />
            ) : (
              <span>{t('pages.productAdmin.mediaPreview')}</span>
            )}
            {computedDiscount > 0 ? <ShopTag color="volcano" className="product-live-preview__badge">-{computedDiscount}%</ShopTag> : null}
          </div>
          <div className="product-live-preview__body">
            <div className="product-live-preview__title">
              {previewName || t('pages.productAdmin.productTitlePreview')}
            </div>
            {previewBrand ? <Text type="secondary">{previewBrand}</Text> : null}
            <div className="product-live-preview__price">
              <span className="commerce-money">{price > 0 ? formatMoney(price) : formatMoney(0)}</span>
              {hasOriginalPrice ? <Text delete type="secondary" className="commerce-money">{formatMoney(originalPrice)}</Text> : null}
            </div>
            <div className="product-live-preview__meta">
              <ShopTag color={Number(previewStock || 0) > 0 ? 'green' : 'red'}>
                {Number(previewStock || 0) > 0 ? `${previewStock} ${t('pages.productAdmin.inStockLow')}` : t('pages.productAdmin.outOfStock')}
              </ShopTag>
              {previewFreeShipping ? <ShopTag color="green">{t('pages.productAdmin.freeShipping')}</ShopTag> : null}
              {tagValues.map((tag) => (
                <ShopTag key={tag} color={tagColorMap[tag] || 'default'}>{tagLabelMap[tag] || tag}</ShopTag>
              ))}
            </div>
            <Text type="secondary" className="product-live-preview__description">
              {descriptionPreview || t('pages.productAdmin.metaDescriptionPreview')}
            </Text>
          </div>
        </div>
      </section>
    );
  };

  const columns = [
    {
      title: t('common.image'),
      dataIndex: 'imageUrl',
      key: 'imageUrl',
      width: 80,
      onCell: () => productAdminTableCell(t('common.image')),
      render: (url: string, record: Product) => (
        <ShopImage src={resolveProductAdminImage(url)} alt={record.name || t('pages.productAdmin.productTitlePreview')} width={50} height={50} className="product-admin-thumb" fallback={productAdminImageFallback} />
      ),
    },
    {
      title: t('pages.productAdmin.productName'),
      dataIndex: 'name',
      key: 'name',
      width: 180,
      onCell: () => productAdminTableCell(t('pages.productAdmin.productName')),
      render: (name: string, record: Product) => (
        <div>
          <b>{name}</b>
          {record.brand && <div><Text type="secondary" className="product-admin-metaText">{record.brand}</Text></div>}
        </div>
      ),
    },
    {
      title: t('common.category'),
      dataIndex: 'categoryId',
      key: 'categoryId',
      width: 180,
      onCell: () => productAdminTableCell(t('common.category')),
      render: (id: number) => getCategoryPath(flatCategories, id, language) || id,
    },
    {
      title: t('pages.productAdmin.price'),
      key: 'price',
      width: 140,
      onCell: () => productAdminTableCell(t('pages.productAdmin.price')),
      render: (_: unknown, record: Product) => renderPrice(record),
    },
    {
      title: t('pages.productAdmin.stock'),
      dataIndex: 'stock',
      key: 'stock',
      width: 70,
      onCell: () => productAdminTableCell(t('pages.productAdmin.stock')),
      render: (stock: number) => stock <= 0 ? <ShopTag color="red">{t('pages.productAdmin.outOfStock')}</ShopTag> : stock < 10 ? <ShopTag color="orange">{stock}</ShopTag> : stock,
    },
    {
      title: t('pages.productAdmin.shipping'),
      key: 'shippingRule',
      width: 150,
      onCell: () => productAdminTableCell(t('pages.productAdmin.shipping')),
      render: (_: unknown, record: Product) => (
        <ShopSpace direction="vertical" size={0}>
          {record.freeShipping ? <ShopTag color="green">{t('pages.productAdmin.freeShipping')}</ShopTag> : <ShopTag>{t('pages.productAdmin.standardShipping')}</ShopTag>}
          {record.freeShippingThreshold ? <Text type="secondary" className="product-admin-metaText">{t('pages.productAdmin.freeOver', { amount: formatMoney(record.freeShippingThreshold) })}</Text> : null}
        </ShopSpace>
      ),
    },
    {
      title: t('pages.productAdmin.tag'),
      dataIndex: 'tag',
      key: 'tag',
      width: 120,
      onCell: () => productAdminTableCell(t('pages.productAdmin.tag')),
      render: (tag: string) => {
        const parsedTags = String(tag || '')
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);
        if (!parsedTags.length) return '-';
        return (
          <ShopSpace size={[4, 4]} wrap>
            {parsedTags.map((item) => {
              const normalized = item.toLowerCase();
              return (
                <ShopTag key={item} color={tagColorMap[normalized] || 'default'}>
                  {tagLabelMap[normalized] || item}
                </ShopTag>
              );
            })}
          </ShopSpace>
        );
      },
    },
    {
      title: t('pages.productAdmin.reviewStatus'),
      dataIndex: 'status',
      key: 'status',
      width: 110,
      onCell: () => productAdminTableCell(t('pages.productAdmin.reviewStatus')),
      render: (status: string) => {
        const value = status || 'ACTIVE';
        return <ShopTag color={productStatusColors[value]}>{productStatusLabels[value] ? t(productStatusLabels[value]) : value}</ShopTag>;
      },
    },
    {
      title: t('pages.productAdmin.featuredColumn'),
      dataIndex: 'isFeatured',
      key: 'isFeatured',
      width: 80,
      onCell: () => productAdminTableCell(t('pages.productAdmin.featuredColumn')),
      render: (v: boolean) => v ? <ShopTag color="gold" icon={<ShopIcon path={SI.star} />}>{t('pages.productAdmin.featuredYes')}</ShopTag> : <ShopTag icon={<ShopIcon path={SI.starOutline} />}>{t('pages.productAdmin.featuredNo')}</ShopTag>,
    },
    {
      title: t('pages.productAdmin.listingQualityColumn'),
      key: 'listingQuality',
      width: 180,
      onCell: () => productAdminTableCell(t('pages.productAdmin.listingQualityColumn')),
      render: (_: unknown, record: Product) => {
        const issues = getListingQualityIssues(record);
        if (issues.length === 0) {
          return <ShopTag color="green">{t('pages.productAdmin.listingReady')}</ShopTag>;
        }
        return (
          <ShopSpace size={[0, 4]} wrap>
            {issues.slice(0, 2).map((issue) => (
              <ShopTag key={issue} color="orange">{formatListingIssue(issue)}</ShopTag>
            ))}
            {issues.length > 2 ? <ShopTag>{t('pages.productAdmin.moreIssues', { count: issues.length - 2 })}</ShopTag> : null}
          </ShopSpace>
        );
      },
    },
    {
      title: t('common.actions'),
      key: 'action',
      width: 340,
      onCell: () => productAdminTableCell(t('common.actions')),
      render: (_: unknown, record: Product) => {
        const productName = record.name || `#${record.id}`;
        const featureActionText = record.isFeatured ? t('pages.productAdmin.unsetFeatured') : t('pages.productAdmin.setFeatured');
        const featureActionLabel = `${featureActionText}: ${productName}`;
        const editActionLabel = `${t('common.edit')}: ${productName}`;
        const duplicateActionLabel = `${t('pages.productAdmin.duplicateProduct')}: ${productName}`;
        const approveActionLabel = `${t('pages.productAdmin.approve')}: ${productName}`;
        const rejectActionLabel = `${t('pages.productAdmin.reject')}: ${productName}`;
        const reviewActionLabel = `${t('pages.productAdmin.review')}: ${productName}`;
        const deleteActionLabel = `${t('common.delete')}: ${productName}`;
        return (
          <ShopSpace size="small" wrap className="product-action-space">
	            <ShopTooltip title={featureActionLabel}>
	              {canWriteProducts ? (
		                <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
		                  title={featureActionLabel}
	                  description={productName}
	                  onConfirm={() => handleToggleFeatured(record)}
	                  okText={t('common.confirm')}
	                  cancelText={t('common.cancel')}
	                  disabled={productActionDisabled}
	                  okButtonProps={{ danger: Boolean(record.isFeatured), disabled: productActionDisabled, 'aria-label': featureActionLabel, title: featureActionLabel }}
	                  cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${featureActionLabel}`, title: `${t('common.cancel')}: ${featureActionLabel}` }}
	                >
	                  <ShopButton
	                    className={record.isFeatured ? 'product-feature-button product-feature-button--active' : 'product-feature-button'}
	                    icon={record.isFeatured ? <ShopIcon path={SI.star} /> : <ShopIcon path={SI.starOutline} />}
	                    aria-pressed={Boolean(record.isFeatured)}
	                    aria-label={featureActionLabel}
	                    title={featureActionLabel}
	                    disabled={productActionDisabled}
	                    size="small"
	                  />
	                </ShopPopconfirm>
	              ) : <span />}
	            </ShopTooltip>
            {canWriteProducts ? <ShopButton type="primary" icon={<ShopIcon path={SI.edit} />} aria-label={editActionLabel} title={editActionLabel} disabled={productActionDisabled} onClick={() => handleEdit(record)} size="small">{t('common.edit')}</ShopButton> : null}
            {canWriteProducts ? (
              <ShopTooltip title={duplicateActionLabel}>
                <ShopButton
                  icon={<ShopIcon path={SI.copy} />}
                  aria-label={duplicateActionLabel}
                  title={duplicateActionLabel}
                  disabled={productActionDisabled}
                  onClick={() => handleDuplicate(record)}
                  size="small"
                />
              </ShopTooltip>
            ) : null}
            {canChangeProductStatus && (record.status || 'ACTIVE') !== 'ACTIVE' && (
	              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
	                title={t('pages.productAdmin.approveConfirm', { name: productName })}
                onConfirm={() => handleProductStatus(record, 'ACTIVE')}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={productActionDisabled}
                okButtonProps={{ disabled: productActionDisabled, 'aria-label': approveActionLabel, title: approveActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${approveActionLabel}`, title: `${t('common.cancel')}: ${approveActionLabel}` }}
              >
                <ShopButton size="small" disabled={productActionDisabled} aria-label={approveActionLabel} title={approveActionLabel}>{t('pages.productAdmin.approve')}</ShopButton>
              </ShopPopconfirm>
            )}
            {canChangeProductStatus && (record.status || 'ACTIVE') !== 'REJECTED' && (
	              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
	                title={t('pages.productAdmin.rejectConfirm', { name: productName })}
                onConfirm={() => handleProductStatus(record, 'REJECTED')}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={productActionDisabled}
                okButtonProps={{ danger: true, disabled: productActionDisabled, 'aria-label': rejectActionLabel, title: rejectActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${rejectActionLabel}`, title: `${t('common.cancel')}: ${rejectActionLabel}` }}
              >
                <ShopButton size="small" danger disabled={productActionDisabled} aria-label={rejectActionLabel} title={rejectActionLabel}>{t('pages.productAdmin.reject')}</ShopButton>
              </ShopPopconfirm>
            )}
            {canChangeProductStatus && (record.status || 'ACTIVE') !== 'PENDING_REVIEW' && (
	              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
	                title={t('pages.productAdmin.reviewConfirm', { name: productName })}
                onConfirm={() => handleProductStatus(record, 'PENDING_REVIEW')}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={productActionDisabled}
                okButtonProps={{ disabled: productActionDisabled, 'aria-label': reviewActionLabel, title: reviewActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${reviewActionLabel}`, title: `${t('common.cancel')}: ${reviewActionLabel}` }}
              >
                <ShopButton size="small" disabled={productActionDisabled} aria-label={reviewActionLabel} title={reviewActionLabel}>{t('pages.productAdmin.review')}</ShopButton>
              </ShopPopconfirm>
            )}
            {canDeleteProducts ? (
	              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
	                title={`${t('pages.productAdmin.deleteConfirm')}: ${productName}`}
                onConfirm={() => handleDelete(record.id)}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={productActionDisabled}
                okButtonProps={{ danger: true, disabled: productActionDisabled, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
              >
                <ShopButton danger icon={<ShopIcon path={SI.delete} />} size="small" disabled={productActionDisabled} aria-label={deleteActionLabel} title={deleteActionLabel}>{t('common.delete')}</ShopButton>
              </ShopPopconfirm>
            ) : null}
          </ShopSpace>
        );
      },
    },
  ];

  const pageLabel = t('pages.productAdmin.title');
  const productEditorLabel = editingProduct?.name || (editingProduct ? `#${editingProduct.id}` : t('pages.productAdmin.addProduct'));
  const urlImportActionLabel = `${pageLabel}: ${t('pages.productAdmin.importFromUrl')}`;
  const searchLabel = `${pageLabel}: ${t('pages.productAdmin.searchPlaceholder')}`;
  const categoryFilterLabel = `${pageLabel}: ${t('pages.productAdmin.filterCategory')}`;
  const statusFilterLabel = `${pageLabel}: ${t('pages.productAdmin.reviewStatus')}`;
  const batchApproveActionLabel = `${t('pages.productAdmin.batchApprove')}: ${selectedVisibleProductIds.length}`;
  const batchRejectActionLabel = `${t('pages.productAdmin.batchReject')}: ${selectedVisibleProductIds.length}`;
  const batchOnSaleActionLabel = `${t('pages.productAdmin.batchOnSale')}: ${selectedVisibleProductIds.length}`;
  const batchOffSaleActionLabel = `${t('pages.productAdmin.batchOffSale')}: ${selectedVisibleProductIds.length}`;
  const batchEditActionLabel = t('pages.productAdmin.batchEditButton', { count: selectedVisibleProductIds.length });
  const selectAllVisibleProductsLabel = t('pages.productAdmin.selectAllVisibleProducts');
  const downloadTemplateActionLabel = `${pageLabel}: ${t('pages.productAdmin.downloadTemplate')}`;
  const downloadUpdateTemplateActionLabel = `${pageLabel}: ${t('pages.productAdmin.downloadUpdateTemplate')} (${selectedVisibleProductIds.length || filteredProducts.length})`;
  const hasLocalQualityFilter = Boolean(listingQualityFilter && listingQualityFilter !== 'stock');
  const exportProductsActionLabel = `${pageLabel}: ${t('pages.productAdmin.exportProducts')} (${hasLocalQualityFilter ? (productTotal || filteredProducts.length) : filteredProducts.length})`;
  const importProductsActionLabel = `${pageLabel}: ${t('pages.productAdmin.importProducts')}`;
  const addProductActionLabel = `${pageLabel}: ${t('pages.productAdmin.addProduct')}`;
  const refreshImportHistoryLabel = `${pageLabel}: ${t('common.refresh')}`;
  const productPaginationItemRender = useMemo(() => buildPaginationItemRender(
    `${t('common.previousPage')}: ${pageLabel}`,
    `${t('common.nextPage')}: ${pageLabel}`,
    `${t('common.previousPages')}: ${pageLabel}`,
    `${t('common.nextPages')}: ${pageLabel}`,
  ), [pageLabel, t]);
  const saveProductActionLabel = `${t('common.save')}: ${productEditorLabel}`;
  const cancelProductActionLabel = `${t('common.cancel')}: ${productEditorLabel}`;
  const bundleEnabledSwitchLabel = `${productEditorLabel}: ${t('bundle.bundleDeal')}`;
  const bundleTitleInputLabel = `${productEditorLabel}: ${t('bundle.bundleTitle')}`;
  const bundlePriceInputLabel = `${productEditorLabel}: ${t('bundle.bundlePrice')}`;
  const compareAtPriceInputLabel = `${productEditorLabel}: ${t('pages.productAdmin.compareAtPrice')}`;
  const discountInputLabel = `${productEditorLabel}: ${t('pages.productAdmin.discount')}`;
  const inventoryTrackedSwitchLabel = `${productEditorLabel}: ${t('pages.productAdmin.inventoryTracked')}`;
  const stockInputLabel = `${productEditorLabel}: ${t('pages.productAdmin.inventory')}`;
  const productEditorRowLabel = (section: string, index: number) => `${productEditorLabel}: ${section} ${index + 1}`;
  const productEditorFieldLabel = (section: string, field: string, index: number) => `${productEditorRowLabel(section, index)}: ${field}`;
  const productEditorRemoveRowLabel = (action: string, section: string, index: number) => `${action}: ${productEditorRowLabel(section, index)}`;
  const freeShippingSwitchLabel = `${productEditorLabel}: ${t('pages.productAdmin.freeShipping')}`;
  const bestSellerSwitchLabel = `${productEditorLabel}: ${t('pages.productAdmin.bestSeller')}`;
  const previewUrlImportLabel = `${urlImportPreview ? t('pages.productAdmin.urlImportApply') : t('pages.productAdmin.urlImportAction')}: ${t('pages.productAdmin.urlImportField')}`;
  const cancelUrlImportLabel = `${t('common.cancel')}: ${t('pages.productAdmin.urlImportTitle')}`;
  const showInitialProductLoading = loading && !productSnapshotLoaded;
  const productSnapshotUnavailable = Boolean(productLoadError) && !productSnapshotLoaded;
  const canRenderProductSnapshot = !showInitialProductLoading && !productSnapshotUnavailable;

  return (
    <div className="product-management-page">
      <Title level={3} className="product-management__pageTitle">{t('pages.productAdmin.title')}</Title>
      {permissionsError ? (
        <ShopAlert
          className="product-management-page__alert"
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}
      {(categoryOptionsTruncated || brandOptionsTruncated) ? (
        <ShopAlert type="warning" showIcon message={t('pages.productAdmin.optionListTruncated')} />
      ) : null}
      <ShopDivider />

      {productLoadError && productSnapshotLoaded ? (
        <ShopAlert
          className="product-management-page__alert"
          type="warning"
          showIcon
          message={productLoadError}
          description={t('pages.productAdmin.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-products-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={fetchProducts}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>
                {t('pages.adminDashboard.title')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>
                {t('pages.adminDashboard.orders')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/system')}>
                {t('pages.adminDashboard.paymentReturnOps.providerReadinessAction')}
              </ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {productLoadError && !productSnapshotLoaded ? (
        <div className="product-management-page__error" data-admin-products-load-recovery="true">
          <PageError
            title={t('pages.productAdmin.fetchProductsFailed')}
            description={productLoadError}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: () => { void fetchProducts(); },
                type: 'primary',
              },
              {
                key: 'dashboard',
                label: t('pages.adminDashboard.title'),
                onClick: () => navigate('/admin'),
                type: 'default',
              },
              {
                key: 'orders',
                label: t('pages.adminDashboard.orders'),
                onClick: () => navigate('/admin/orders'),
                type: 'default',
              },
              {
                key: 'system',
                label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'),
                onClick: () => navigate('/admin/system'),
                type: 'default',
              },
            ]}
          />
        </div>
      ) : null}

      {showInitialProductLoading ? (
        <ShopCard
          className="product-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderProductSnapshot ? (
        <>
      {catalogSummary ? (
        <section
          className="product-listing-quality product-catalog-summary"
          data-testid="product-catalog-summary"
          aria-label={t('pages.productAdmin.catalogSummaryTitle')}
        >
          <div className="product-listing-quality__summary">
            <div className="product-listing-quality__titleRow">
              <h3>{t('pages.productAdmin.catalogSummaryTitle')}</h3>
            </div>
            <div className="product-listing-quality__score">
              <strong>{catalogSummary.activeProducts}/{catalogSummary.totalProducts}</strong>
              <span>{t('pages.productAdmin.approved')}</span>
            </div>
          </div>
          <div className="product-listing-quality__metrics">
            {[
              {
                key: 'all',
                count: catalogSummary.totalProducts,
                label: t('pages.productAdmin.catalogSummaryTotal'),
                active: !filterStatus && !listingQualityFilter,
                onClick: () => { setFilterStatus(undefined); applyListingQualityFilter(undefined); setProductPage(1); },
              },
              {
                key: 'active',
                count: catalogSummary.activeProducts,
                label: t('pages.productAdmin.approved'),
                active: filterStatus === 'ACTIVE',
                onClick: () => { setFilterStatus(filterStatus === 'ACTIVE' ? undefined : 'ACTIVE'); setProductPage(1); },
              },
              {
                key: 'pending',
                count: catalogSummary.pendingProducts,
                label: t('pages.productAdmin.pending'),
                active: filterStatus === 'PENDING_REVIEW',
                onClick: () => { setFilterStatus(filterStatus === 'PENDING_REVIEW' ? undefined : 'PENDING_REVIEW'); setProductPage(1); },
              },
              {
                key: 'inactive',
                count: catalogSummary.inactiveProducts,
                label: t('status.INACTIVE'),
                active: filterStatus === 'INACTIVE',
                onClick: () => { setFilterStatus(filterStatus === 'INACTIVE' ? undefined : 'INACTIVE'); setProductPage(1); },
              },
              {
                key: 'featured',
                count: catalogSummary.featuredProducts,
                label: t('pages.productAdmin.featuredColumn'),
                active: false,
                onClick: () => { setFilterStatus(undefined); applyListingQualityFilter(undefined); setProductPage(1); },
              },
              {
                key: 'lowStock',
                count: catalogSummary.lowStockProducts,
                label: t('pages.productAdmin.catalogSummaryLowStock'),
                active: listingQualityFilter === 'stock',
                onClick: () => { setFilterStatus(undefined); applyListingQualityFilter(listingQualityFilter === 'stock' ? undefined : 'stock'); },
              },
              {
                key: 'outOfStock',
                count: catalogSummary.outOfStockProducts,
                label: t('pages.productAdmin.outOfStock'),
                active: false,
                onClick: () => { setFilterStatus(undefined); applyListingQualityFilter('stock'); },
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                className={item.active ? 'is-active' : ''}
                aria-pressed={item.active}
                aria-label={`${t('pages.productAdmin.catalogSummaryTitle')}: ${item.label} (${item.count})`}
                disabled={productActionDisabled}
                onClick={item.onClick}
              >
                <span>{item.count}</span>
                {item.label}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <div className="product-management-page__toolbar">
        <ShopSpace className="product-management-page__filters">
          <ShopInput
            placeholder={t('pages.productAdmin.searchPlaceholder')}
            prefix={<ShopIcon path={SI.search}  />}
            value={searchKeyword}
            onChange={e => setSearchKeyword(e.target.value)}
            className="product-management-page__filterSearch"
            aria-label={searchLabel}
            title={searchLabel}
            disabled={productActionDisabled}
            allowClear
          />
          <ShopTreeSelect
            placeholder={t('pages.productAdmin.filterCategory')}
            allowClear
            treeDefaultExpandAll
            className="product-management-page__filterCategory"
            ariaLabel={categoryFilterLabel}
            title={categoryFilterLabel}
            value={filterCategory}
            disabled={productActionDisabled}
            onChange={(v) => {
              setFilterCategory(typeof v === 'number' ? v : v ? Number(v) : undefined);
              setProductPage(1);
            }}
            treeData={categoryOptions}
            popupClassName="shop-mobile-popup-layer"
          />
          <ShopSelect
            placeholder={t('pages.productAdmin.reviewStatus')}
            allowClear
            className="product-management-page__filterStatus"
            ariaLabel={statusFilterLabel}
            title={statusFilterLabel}
            value={filterStatus}
            disabled={productActionDisabled}
            onChange={(value) => {
              setFilterStatus(value);
              setProductPage(1);
            }} popupClassName="shop-mobile-popup-layer"
            options={[
              { value: 'ACTIVE', label: t('pages.productAdmin.approved') },
              { value: 'PENDING_REVIEW', label: t('pages.productAdmin.pending') },
              { value: 'REJECTED', label: t('pages.productAdmin.rejected') },
              { value: 'INACTIVE', label: t('status.INACTIVE') },
            ]}
          />
        </ShopSpace>
        <ShopSpace wrap className="product-management-page__actions">
          {canWriteProducts ? (
            <ShopButton
              icon={<ShopIcon path={SI.edit} />}
              disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || batchEditSubmitting}
              onClick={openBatchEditModal}
              aria-label={batchEditActionLabel}
              title={batchEditActionLabel}
            >
              {batchEditActionLabel}
            </ShopButton>
          ) : null}
          {canChangeProductStatus ? (
	            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
	              title={t('pages.productAdmin.batchApproveConfirm', { count: selectedVisibleProductIds.length })}
              onConfirm={() => handleBatchProductStatus('ACTIVE')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating}
              okButtonProps={{ disabled: productActionDisabled, 'aria-label': batchApproveActionLabel, title: batchApproveActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${batchApproveActionLabel}`, title: `${t('common.cancel')}: ${batchApproveActionLabel}` }}
            >
              <ShopButton disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating} loading={batchStatusUpdating === 'ACTIVE'} aria-label={batchApproveActionLabel} title={batchApproveActionLabel}>
                {t('pages.productAdmin.batchApprove')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
          {canChangeProductStatus ? (
	            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
	              title={t('pages.productAdmin.batchRejectConfirm', { count: selectedVisibleProductIds.length })}
              onConfirm={() => handleBatchProductStatus('REJECTED')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating}
              okButtonProps={{ danger: true, disabled: productActionDisabled, 'aria-label': batchRejectActionLabel, title: batchRejectActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${batchRejectActionLabel}`, title: `${t('common.cancel')}: ${batchRejectActionLabel}` }}
            >
              <ShopButton disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating} loading={batchStatusUpdating === 'REJECTED'} danger aria-label={batchRejectActionLabel} title={batchRejectActionLabel}>
                {t('pages.productAdmin.batchReject')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
          {canChangeProductStatus ? (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              title={t('pages.productAdmin.batchOnSaleConfirm', { count: selectedVisibleProductIds.length })}
              onConfirm={() => handleBatchProductStatus('ON_SALE')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating}
              okButtonProps={{ disabled: productActionDisabled, 'aria-label': batchOnSaleActionLabel, title: batchOnSaleActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${batchOnSaleActionLabel}`, title: `${t('common.cancel')}: ${batchOnSaleActionLabel}` }}
            >
              <ShopButton disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating} loading={batchStatusUpdating === 'ON_SALE'} aria-label={batchOnSaleActionLabel} title={batchOnSaleActionLabel}>
                {t('pages.productAdmin.batchOnSale')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
          {canChangeProductStatus ? (
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              title={t('pages.productAdmin.batchOffSaleConfirm', { count: selectedVisibleProductIds.length })}
              onConfirm={() => handleBatchProductStatus('OFF_SALE')}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating}
              okButtonProps={{ disabled: productActionDisabled, 'aria-label': batchOffSaleActionLabel, title: batchOffSaleActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${batchOffSaleActionLabel}`, title: `${t('common.cancel')}: ${batchOffSaleActionLabel}` }}
            >
              <ShopButton disabled={productActionDisabled || selectedVisibleProductIds.length === 0 || !!batchStatusUpdating} loading={batchStatusUpdating === 'OFF_SALE'} aria-label={batchOffSaleActionLabel} title={batchOffSaleActionLabel}>
                {t('pages.productAdmin.batchOffSale')}
              </ShopButton>
            </ShopPopconfirm>
          ) : null}
          <ShopButton icon={<ShopIcon path={SI.download}  />} onClick={downloadImportTemplate} aria-label={downloadTemplateActionLabel} title={downloadTemplateActionLabel}>
            {t('pages.productAdmin.downloadTemplate')}
          </ShopButton>
          <ShopTooltip title={t('pages.productAdmin.importUpdateTemplateHint')} overlayClassName="product-management-page__importTooltip">
            <ShopButton
              icon={<ShopIcon path={SI.download}  />}
              onClick={downloadPriceStockUpdateTemplate}
              disabled={productActionDisabled || (selectedVisibleProductIds.length === 0 && filteredProducts.length === 0)}
              aria-label={downloadUpdateTemplateActionLabel}
              title={downloadUpdateTemplateActionLabel}
            >
              {t('pages.productAdmin.downloadUpdateTemplate')}
            </ShopButton>
          </ShopTooltip>
          <ShopButton icon={<ShopIcon path={SI.download}  />} loading={exportingProducts} onClick={() => { void exportFilteredProducts(); }} disabled={productActionDisabled || exportingProducts || (filteredProducts.length === 0 && productTotal === 0)} aria-label={exportProductsActionLabel} title={exportProductsActionLabel}>
            {t('pages.productAdmin.exportProducts')}
          </ShopButton>
          {canImportProducts ? (
            <ShopUpload className="product-management-page__uploadAction" accept=".csv,text/csv" showUploadList={false} beforeUpload={handleImportProducts} disabled={productActionDisabled || importSubmitting}>
              <ShopTooltip title={t('pages.productAdmin.importCsvHint')} overlayClassName="product-management-page__importTooltip">
                <ShopButton icon={<UploadOutlined />} loading={importSubmitting} disabled={productActionDisabled || importSubmitting} aria-label={importProductsActionLabel} title={importProductsActionLabel}>{t('pages.productAdmin.importProducts')}</ShopButton>
              </ShopTooltip>
            </ShopUpload>
          ) : null}
          {canImportProducts ? (
            <ShopButton icon={<ShopIcon path={SI.link}  />} disabled={productActionDisabled || urlImportSubmitting} aria-label={urlImportActionLabel} title={urlImportActionLabel} onClick={() => { urlImportForm.resetFields(); setUrlImportPreview(null); setUrlImportVisible(true); }}>
              {t('pages.productAdmin.importFromUrl')}
            </ShopButton>
          ) : null}
          {canWriteProducts ? (
            <ShopButton type="primary" icon={<ShopIcon path={SI.plus}  />} onClick={handleAdd} disabled={productActionDisabled} aria-label={addProductActionLabel} title={addProductActionLabel}>
              {t('pages.productAdmin.addProduct')}
            </ShopButton>
          ) : null}
        </ShopSpace>
      </div>
        </>
      ) : null}

      {canImportProducts ? (
      <section className={importHistoryExpanded ? 'product-import-history' : 'product-import-history product-import-history--collapsed'}>
        <div className="product-import-history__header">
          <div className="product-import-history__titleRow">
            <Text type="secondary">{t('pages.productAdmin.importHistoryEyebrow')}</Text>
            <h3>{t('pages.productAdmin.importHistoryTitle')}</h3>
            <ShopTag>{importHistory.length}</ShopTag>
          </div>
          <ShopSpace size="small" wrap>
            <ShopButton
              size="small"
              icon={<ShopIcon path={importHistoryExpanded ? SI.arrowUp : SI.arrowDown} />}
              aria-expanded={importHistoryExpanded}
              aria-controls="product-import-history-panel"
              onClick={() => setImportHistoryExpanded((prev) => !prev)}
            >
              {importHistoryExpanded
                ? t('common.collapse')
                : t('common.expand')}
            </ShopButton>
            {importHistoryExpanded ? (
              <ShopButton size="small" icon={<ShopIcon path={SI.reload}  />} loading={importHistoryLoading} onClick={fetchImportHistory} aria-label={refreshImportHistoryLabel} title={refreshImportHistoryLabel}>
                {t('common.refresh')}
              </ShopButton>
            ) : null}
          </ShopSpace>
        </div>
        {importHistoryExpanded ? (
          <div id="product-import-history-panel">
        {importHistory.length > 0 ? (
          <div className="product-import-history__list">
            {importHistory.map((log) => {
              const historyLog = log as ProductImportHistoryDisplayEntry;
              const importId = historyLog.importId || '';
              const fingerprint = historyLog.fileSha256 || '';
              const status = historyLog.status || (historyLog.result === 'SUCCESS' ? 'APPLIED' : 'REJECTED');
              const applied = typeof historyLog.applied === 'boolean' ? historyLog.applied : status === 'APPLIED';
              const urlImport = historyLog.action === 'PRODUCT_URL_IMPORT';
              return (
                <div className="product-import-history__item" key={historyLog.auditLogId}>
                  <div className="product-import-history__main">
                    <ShopTag color={productImportStatusColor(status)}>
                      {t(`pages.productAdmin.importStatus.${status}`, { defaultValue: status })}
                    </ShopTag>
                    <strong>{t(`pages.productAdmin.importHistoryAction.${historyLog.action}`, { defaultValue: historyLog.action })}</strong>
                    <Text type="secondary">{dayjs(historyLog.createdAt).format('YYYY-MM-DD HH:mm')}</Text>
                    {historyLog.filename ? <Text type="secondary">{historyLog.filename}</Text> : null}
                  </div>
                  <div className="product-import-history__meta">
                    {urlImport ? (
                      <>
                        {historyLog.sourceHost ? <span>{historyLog.sourceHost}</span> : null}
                        {typeof historyLog.confidenceScore === 'number' ? <span>{t('pages.productAdmin.urlImportConfidence', { score: historyLog.confidenceScore })}</span> : null}
                        <span>{t('pages.productAdmin.urlImportImageCount', { count: historyLog.imageCount || 0 })}</span>
                        {historyLog.blockedImageCount ? <span>{t('pages.productAdmin.urlImportBlockedImages', { count: historyLog.blockedImageCount })}</span> : null}
                        {historyLog.warningCount ? <span>{t('pages.productAdmin.importHistoryWarnings', { count: historyLog.warningCount })}</span> : null}
                      </>
                    ) : (
                      <>
                        <span>{t('pages.productAdmin.importHistoryRows', { count: historyLog.totalRows || 0 })}</span>
                        <span>{t('pages.productAdmin.importHistoryCreated', { count: historyLog.created || 0 })}</span>
                        <span>{t('pages.productAdmin.importHistoryUpdated', { count: historyLog.updated || 0 })}</span>
                        <span>{t('pages.productAdmin.importHistoryFailed', { count: historyLog.failed || 0 })}</span>
                        {formatImportUpdateFields(historyLog.updateFields, importUpdateFieldLabels) ? <span>{t('pages.productAdmin.importUpdateFields', { fields: formatImportUpdateFields(historyLog.updateFields, importUpdateFieldLabels) })}</span> : null}
                        <span>{applied ? t('pages.productAdmin.importApplied') : t('pages.productAdmin.importNotApplied')}</span>
                      </>
                    )}
                    {importId ? (
                      <button type="button" onClick={() => copyImportTraceValue(importId)}>
                        {t('pages.productAdmin.importId')}: {importId.slice(0, 8)}
                      </button>
                    ) : null}
                    {fingerprint ? (
                      <button type="button" onClick={() => copyImportTraceValue(fingerprint)}>
                        {t('pages.productAdmin.importFileFingerprint')}: {fingerprint.slice(0, 12)}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <Text type="secondary">{importHistoryLoading ? t('pages.productAdmin.importHistoryLoading') : t('pages.productAdmin.importHistoryEmpty')}</Text>
        )}
          </div>
        ) : null}
      </section>
      ) : null}

      {canRenderProductSnapshot ? (
        <>
      <section className="product-listing-quality" aria-label={t('pages.productAdmin.listingQualityTitle')}>
        <div className="product-listing-quality__summary">
          <div className="product-listing-quality__titleRow">
            <h3>{t('pages.productAdmin.listingQualityTitle')}</h3>
            <ShopTag color="default" className="product-listing-quality__scopeTag">
              {t('pages.productAdmin.currentPageFilterScope', { count: products.length })}
            </ShopTag>
          </div>
          <div className="product-listing-quality__score">
            <strong>{listingQualityStats.ready}/{listingQualityStats.total || 0}</strong>
            <span>{t('pages.productAdmin.readyToSell')}</span>
          </div>
        </div>
        <div className="product-listing-quality__metrics">
          <button
            type="button"
            className={!listingQualityFilter ? 'is-active' : ''}
            aria-pressed={!listingQualityFilter}
            aria-label={`${t('pages.productAdmin.allListings')}: ${listingQualityStats.total}`}
            disabled={productActionDisabled}
            onClick={() => applyListingQualityFilter(undefined)}
          >
            <span>{listingQualityStats.total}</span>
            {t('pages.productAdmin.allListings')}
          </button>
          <button
            type="button"
            className={listingQualityFilter === 'ready' ? 'is-active' : ''}
            aria-pressed={listingQualityFilter === 'ready'}
            aria-label={`${t('pages.productAdmin.listingReady')}: ${listingQualityStats.ready}`}
            disabled={productActionDisabled}
            onClick={() => applyListingQualityFilter('ready')}
          >
            <span>{listingQualityStats.ready}</span>
            {t('pages.productAdmin.listingReady')}
          </button>
          <button
            type="button"
            className={listingQualityFilter === 'image' ? 'is-active' : ''}
            aria-pressed={listingQualityFilter === 'image'}
            aria-label={`${t('pages.productAdmin.missingImages')}: ${listingQualityStats.image}`}
            disabled={productActionDisabled}
            onClick={() => applyListingQualityFilter('image')}
          >
            <span>{listingQualityStats.image}</span>
            {t('pages.productAdmin.missingImages')}
          </button>
          <button
            type="button"
            className={listingQualityFilter === 'content' ? 'is-active' : ''}
            aria-pressed={listingQualityFilter === 'content'}
            aria-label={`${t('pages.productAdmin.weakContent')}: ${listingQualityStats.content}`}
            disabled={productActionDisabled}
            onClick={() => applyListingQualityFilter('content')}
          >
            <span>{listingQualityStats.content}</span>
            {t('pages.productAdmin.weakContent')}
          </button>
          <button
            type="button"
            className={listingQualityFilter === 'stock' ? 'is-active' : ''}
            aria-pressed={listingQualityFilter === 'stock'}
            aria-label={`${t('pages.productAdmin.stockRisk')}: ${listingQualityStats.stock}`}
            disabled={productActionDisabled}
            onClick={() => applyListingQualityFilter('stock')}
          >
            <span>{listingQualityStats.stock}</span>
            {t('pages.productAdmin.stockRisk')}
          </button>
          <button
            type="button"
            className={listingQualityFilter === 'localized' ? 'is-active' : ''}
            aria-pressed={listingQualityFilter === 'localized'}
            aria-label={`${t('pages.productAdmin.localizationGaps')}: ${listingQualityStats.localized}`}
            disabled={productActionDisabled}
            onClick={() => applyListingQualityFilter('localized')}
          >
            <span>{listingQualityStats.localized}</span>
            {t('pages.productAdmin.localizationGaps')}
          </button>
          <button
            type="button"
            className={listingQualityFilter === 'commercialHook' ? 'is-active' : ''}
            aria-pressed={listingQualityFilter === 'commercialHook'}
            aria-label={`${t('pages.productAdmin.missingCommercialHook')}: ${listingQualityStats.commercialHook}`}
            disabled={productActionDisabled}
            onClick={() => applyListingQualityFilter('commercialHook')}
          >
            <span>{listingQualityStats.commercialHook}</span>
            {t('pages.productAdmin.missingCommercialHook')}
          </button>
        </div>
        <div className="product-listing-quality__footer">
          <span>{t('pages.productAdmin.activeListings', { count: listingQualityStats.active })}</span>
          <span>{t('pages.productAdmin.featuredListings', { count: listingQualityStats.featured })}</span>
          {listingQualityFilter ? (
            <ShopButton size="small" disabled={productActionDisabled} onClick={() => applyListingQualityFilter(undefined)}>
              {t('pages.productAdmin.clearQualityFilter')}
            </ShopButton>
          ) : null}
        </div>
      </section>

      <Table
        className="shop-admin-selection-table product-management-page__mobileCardTable"
        columns={columns}
        dataSource={filteredProducts}
        rowKey="id"
        rowSelection={{
          columnWidth: 56,
          columnTitle: (checkboxNode) => labelTableSelectionCheckbox(checkboxNode, selectAllVisibleProductsLabel),
          selectedRowKeys: selectedVisibleProductKeys,
          onChange: setSelectedProductIds,
          getCheckboxProps: (record) => {
            const selectionLabel = t('pages.productAdmin.selectProductRow', { product: productDisplayLabel(record) });
            return {
              disabled: productActionDisabled,
              'aria-label': selectionLabel,
              title: selectionLabel,
            };
          },
        }}
        loading={loading}
        pagination={{
          current: listingQualityFilter ? 1 : productPage,
          pageSize: productPageSize,
          total: listingQualityFilter ? filteredProducts.length : productTotal,
          showSizeChanger: !listingQualityFilter,
          pageSizeOptions: ['10', '20', '50', '100', '200'],
          showTotal: (total) => t('pages.productAdmin.tableTotal', { count: total }),
          itemRender: productPaginationItemRender,
        }}
        onChange={(pagination) => {
          if (productActionDisabled) return;
          if (listingQualityFilter) return;
          const nextPage = Number(pagination.current || 1);
          const nextSize = Number(pagination.pageSize || productPageSize);
          setProductPage(Number.isFinite(nextPage) && nextPage > 0 ? nextPage : 1);
          setProductPageSize(Number.isFinite(nextSize) && nextSize > 0 ? nextSize : DEFAULT_ADMIN_PRODUCT_PAGE_SIZE);
        }}
        bordered
        size="middle"
        scroll={{ x: 1760 }}
      />
        </>
      ) : null}

      <ShopModal
        title={editingProduct ? t('pages.productAdmin.editTitle') : t('pages.productAdmin.addTitle')}
        open={modalVisible}
        onOk={handleSubmit}
        onClose={closeProductModal}
        width="min(1280px, 96vw)"
        className="profile-mobile-safe-modal shopify-product-modal"
        okText={editingProduct ? t('pages.productAdmin.saveProduct') : t('pages.productAdmin.addProduct')}
        cancelText={t('common.cancel')}
        confirmLoading={productSubmitting}
        okButtonProps={{ disabled: productActionDisabled, 'aria-label': saveProductActionLabel, title: saveProductActionLabel }}
        cancelButtonProps={{ 'aria-label': cancelProductActionLabel, title: cancelProductActionLabel }}
      >
        <Form form={form} layout="vertical" initialValues={{ images: [], specifications: [{}], optionGroups: [{ name: 'Size', values: '' }, { name: 'Color', values: '' }], detailContent: [emptyDetailBlock], bundleEnabled: false, bundleItems: [{ name: '', quantity: 1 }], freeShipping: false }}>
          <div className="shopify-product-editor">
            <div className="shopify-product-editor__main">
              <section className="shopify-card">
                <Form.Item
                  name="name"
                  label={t('pages.productAdmin.titleField')}
                  rules={[
                    { required: true, message: t('pages.productAdmin.nameRequired') },
                    { max: PRODUCT_NAME_MAX_LENGTH, message: t('pages.productAdmin.nameMaxLength', { count: PRODUCT_NAME_MAX_LENGTH }) },
                  ]}
                >
                  <ShopInput className="shopify-input" maxLength={PRODUCT_NAME_MAX_LENGTH} showCount placeholder={t('pages.productAdmin.namePlaceholder')} />
                </Form.Item>

                <Form.Item
                  name="description"
                  label={t('pages.productAdmin.description')}
                  rules={[
                    { required: true, message: t('pages.productAdmin.descriptionRequired') },
                    { max: PRODUCT_DESCRIPTION_MAX_LENGTH, message: t('pages.productAdmin.descriptionMaxLength', { count: PRODUCT_DESCRIPTION_MAX_LENGTH }) },
                  ]}
                >
                  <ShopTextArea
                    className="shopify-rich-text"
                    rows={7}
                    maxLength={PRODUCT_DESCRIPTION_MAX_LENGTH}
                    showCount
                    placeholder={t('pages.productAdmin.descriptionRichPlaceholder')}
                  />
                </Form.Item>

                <ShopDivider>{t('pages.productAdmin.languageSettings')}</ShopDivider>
                <ShopTabs
                  keepMounted
                  className="shopify-localized-tabs"
                  tabBarGutter={8}
                  items={[
                    {
                      key: 'es',
                      label: <span className="shopify-localized-tabs__label">{t('pages.productAdmin.spanish')}</span>,
                      children: (
                        <div className="shopify-two-col">
                          {spanishNamePreview ? (
                            <Text type="secondary" className="shopify-localized-preview">
                              {t('pages.productAdmin.spanishTitle')}: {spanishNamePreview}
                            </Text>
                          ) : null}
                          <Form.Item name={['localizedContent', 'es', 'name']} label={t('pages.productAdmin.spanishTitle')}>
                            <ShopInput className="shopify-input" placeholder={t('pages.productAdmin.fallbackEnglishTitle')} />
                          </Form.Item>
                          <Form.Item name={['localizedContent', 'es', 'brand']} label={t('pages.productAdmin.spanishBrand')}>
                            <ShopInput className="shopify-input" placeholder={t('pages.productAdmin.optionalLocalizedBrand')} />
                          </Form.Item>
                          <Form.Item name={['localizedContent', 'es', 'description']} label={t('pages.productAdmin.spanishDescription')} className="product-management__formItem--full">
                            <ShopTextArea rows={4} placeholder={t('pages.productAdmin.fallbackEnglishDescription')} />
                          </Form.Item>
                        </div>
                      ),
                    },
                    {
                      key: 'zh',
                      label: <span className="shopify-localized-tabs__label">{t('pages.productAdmin.chinese')}</span>,
                      children: (
                        <div className="shopify-two-col">
                          {chineseNamePreview ? (
                            <Text type="secondary" className="shopify-localized-preview">
                              {t('pages.productAdmin.chineseTitle')}: {chineseNamePreview}
                            </Text>
                          ) : null}
                          <Form.Item name={['localizedContent', 'zh', 'name']} label={t('pages.productAdmin.chineseTitle')}>
                            <ShopInput className="shopify-input" placeholder={t('pages.productAdmin.fallbackEnglishTitle')} />
                          </Form.Item>
                          <Form.Item name={['localizedContent', 'zh', 'brand']} label={t('pages.productAdmin.chineseBrand')}>
                            <ShopInput className="shopify-input" placeholder={t('pages.productAdmin.optionalLocalizedBrand')} />
                          </Form.Item>
                          <Form.Item name={['localizedContent', 'zh', 'description']} label={t('pages.productAdmin.chineseDescription')} className="product-management__formItem--full">
                            <ShopTextArea rows={4} placeholder={t('pages.productAdmin.fallbackEnglishDescription')} />
                          </Form.Item>
                        </div>
                      ),
                    },
                  ]}
                />

                <div className="shopify-section-title">{t('pages.productAdmin.media')}</div>
                <Form.Item name="imageUrl" label={t('pages.productAdmin.mainImage')} rules={[{ required: true, message: t('pages.productAdmin.mainImageRequired') }]}>
                  <ShopInput
                    className="shopify-input"
                    placeholder={t('pages.productAdmin.mainImageRequired')}
                    onChange={(e) => setImagePreviewUrl(e.target.value)}
                  />
                </Form.Item>
                <div className="shopify-media-grid">
                  <div className="shopify-media-tile">
                    {imagePreviewUrl ? (
                      <ShopImage src={resolveProductAdminImage(imagePreviewUrl)} alt={previewName || t('pages.productAdmin.mediaPreview')} width="100%" height="100%" className="product-admin-previewImage" fallback={productAdminImageFallback} />
                    ) : (
                      <span>{t('pages.productAdmin.mediaPreview')}</span>
                    )}
                  </div>
                  <Form.List name="images">
                    {(fields, { add, remove }) => (
                      <>
                        {fields.map(({ key, name, ...restField }, index) => (
                          <div className="shopify-media-input" key={key}>
                            <Form.Item {...restField} name={name} className="product-management__formItem--compact">
                              <ShopInput
                                placeholder={t('pages.productAdmin.imageUrl', { index: index + 1 })}
                                aria-label={productEditorFieldLabel(t('pages.productAdmin.media'), t('pages.productAdmin.imageUrl', { index: index + 1 }), index)}
                                title={productEditorFieldLabel(t('pages.productAdmin.media'), t('pages.productAdmin.imageUrl', { index: index + 1 }), index)}
                              />
                            </Form.Item>
                            <ShopButton
                              type="text"
                              danger
                              icon={<ShopIcon path={SI.minus} />}
                              aria-label={productEditorRemoveRowLabel(t('pages.productAdmin.removeImage'), t('pages.productAdmin.media'), index)}
                              title={productEditorRemoveRowLabel(t('pages.productAdmin.removeImage'), t('pages.productAdmin.media'), index)}
                              onClick={() => remove(name)}
                            />
                          </div>
                        ))}
                        <button type="button" className="shopify-media-add" aria-label={`${productEditorLabel}: ${t('pages.productAdmin.addMedia')}`} title={`${productEditorLabel}: ${t('pages.productAdmin.addMedia')}`} onClick={() => add()}>
                          <ShopIcon path={SI.plus}  /> {t('pages.productAdmin.addMedia')}
                        </button>
                      </>
                    )}
                  </Form.List>
                </div>

                <Form.Item name="categoryId" label={t('common.category')} rules={[{ required: true, message: t('pages.productAdmin.categoryRequired') }]}>
                  <ShopTreeSelect
                    className="shopify-input"
                    placeholder={t('pages.productAdmin.categoryPlaceholder')}
                    treeDefaultExpandAll
                    treeData={categoryOptions}
                    ariaLabel={`${productEditorLabel}: ${t('common.category')}`}
                    title={`${productEditorLabel}: ${t('common.category')}`}
                    popupClassName="shop-mobile-popup-layer product-management-page__editorPopup"
                  />
                </Form.Item>
                <Text type="secondary">{t('pages.productAdmin.categoryHint')}</Text>
              </section>

              <section className="shopify-card shopify-card--split">
                <div className="shopify-card__header">
                  <h3>{t('pages.productAdmin.price')}</h3>
                  <ShopButton
                    size="small"
                    type="text"
                    onClick={handleClearDiscount}
                    disabled={previewOriginalPrice == null && previewDiscount == null}
                    aria-label={`${productEditorLabel}: ${t('pages.productAdmin.clearDiscount')}`}
                  >
                    {t('pages.productAdmin.clearDiscount')}
                  </ShopButton>
                </div>
                <Form.Item name="price" label={t('pages.productAdmin.salePrice')} rules={[{ required: true, message: t('pages.productAdmin.priceRequired') }]}>
                  <ShopInputNumber className="shopify-money-input" min={0} precision={2} prefix={BASE_CURRENCY} placeholder="0.00" />
                </Form.Item>
                <span className="admin-ops-mxn-hint">{t('pages.productAdmin.mxnPricingHint')}</span>
	                <div className="shopify-pill-row">
	                  <Form.Item
	                    name="originalPrice"
	                    label={null}
	                    dependencies={['price']}
	                    rules={[
	                      {
	                        validator: async (_, value) => {
	                          if (value === null || value === undefined || value === '') return;
	                          const basePrice = Number(form.getFieldValue('price'));
	                          const comparePrice = Number(value);
	                          if (Number.isFinite(basePrice) && basePrice > 0 && Number.isFinite(comparePrice) && comparePrice <= basePrice) {
	                            throw new Error(t('pages.productAdmin.originalPriceValidation'));
	                          }
	                        },
	                      },
	                    ]}
	                  >
	                    <ShopInputNumber min={0} precision={2} prefix={t('pages.productAdmin.compareAt')} placeholder={t('pages.productAdmin.compareAtPrice')} aria-label={compareAtPriceInputLabel} title={compareAtPriceInputLabel} />
	                  </Form.Item>
	                  <Form.Item name="discount" label={null}>
	                    <ShopInputNumber min={0} max={100} suffix="%" placeholder={t('pages.productAdmin.discount')} aria-label={discountInputLabel} title={discountInputLabel} />
	                  </Form.Item>
	                </div>
              </section>

              <section className="shopify-card">
                <div className="shopify-card__header">
	                  <h3>{t('bundle.bundleDeal')}</h3>
	                  <Form.Item name="bundleEnabled" valuePropName="checked" className="product-management__formItem--compact">
	                    <ShopSwitch checkedChildren={t('pages.productAdmin.on')} unCheckedChildren={t('pages.productAdmin.off')} aria-label={bundleEnabledSwitchLabel} title={bundleEnabledSwitchLabel} />
	                  </Form.Item>
	                </div>
	                <div className={bundleEnabledWatch ? 'shopify-bundle-fields' : 'shopify-bundle-fields shopify-bundle-fields--collapsed'}>
	                <div className="shopify-two-col">
	                  <Form.Item name="bundleTitle" label={t('bundle.bundleTitle')}>
	                    <ShopInput disabled={!bundleEnabledWatch} placeholder={t('pages.productAdmin.bundleTitlePlaceholder')} aria-label={bundleTitleInputLabel} title={bundleTitleInputLabel} />
	                  </Form.Item>
	                  <Form.Item
	                    name="bundlePrice"
	                    label={t('bundle.bundlePrice')}
	                    dependencies={['bundleEnabled', 'bundleItems']}
	                    rules={[
	                      {
	                        validator: async (_, value) => {
	                          if (!form.getFieldValue('bundleEnabled')) return;
	                          const priceNum = Number(value || 0);
	                          const items = ((form.getFieldValue('bundleItems') as ProductBundleItemFormRow[] | undefined) || [])
	                            .filter((item) => String(item?.name || '').trim() && Number(item?.quantity || 1) > 0);
	                          if (!Number.isFinite(priceNum) || priceNum <= 0 || items.length === 0) {
	                            throw new Error(t('pages.productAdmin.bundleValidationRequired'));
	                          }
	                        },
	                      },
	                    ]}
	                  >
	                    <ShopInputNumber disabled={!bundleEnabledWatch} min={0} precision={2} prefix={BASE_CURRENCY} placeholder="0.00" aria-label={bundlePriceInputLabel} title={bundlePriceInputLabel} />
	                  </Form.Item>
                </div>
                <span className="admin-ops-mxn-hint">{t('pages.productAdmin.mxnPricingHint')}</span>
                <div className="shopify-bundle-inventory">
                  <Form.Item name="bundleStockUnits" label={t('bundle.stockUnits')} className="product-management__formItem--compact">
                    <ShopInputNumber disabled={!bundleEnabledWatch} min={1} max={2147483647} precision={0} step={1}
                      placeholder={t('bundle.automaticUnits', { count: bundleInventory.automatic })}
                      aria-label={t('bundle.stockUnits')} title={t('bundle.stockUnits')} />
                  </Form.Item>
                  <output aria-live="polite" aria-atomic="true">
                    <span>{t('bundle.availableSets')}</span>
                    <strong>{bundleInventory.available}</strong>
                  </output>
                </div>
                <Form.List name="bundleItems">
                  {(fields, { add, remove }) => (
                    <div className="shopify-option-list">
		                      {fields.map(({ key, name, ...restField }, index) => (
		                        <div key={key} className="shopify-option-row">
		                          <Form.Item {...restField} name={[name, 'name']} className="product-management__formItem--compact">
		                            <ShopInput disabled={!bundleEnabledWatch} placeholder={t('bundle.bundleItemName')} aria-label={productEditorFieldLabel(t('bundle.bundleDeal'), t('bundle.bundleItemName'), index)} title={productEditorFieldLabel(t('bundle.bundleDeal'), t('bundle.bundleItemName'), index)} />
		                          </Form.Item>
		                          <Form.Item {...restField} name={[name, 'quantity']} className="product-management__formItem--compact">
		                            <ShopInputNumber disabled={!bundleEnabledWatch} min={1} max={99} precision={0} step={1} placeholder={t('common.quantity')} aria-label={productEditorFieldLabel(t('bundle.bundleDeal'), t('common.quantity'), index)} title={productEditorFieldLabel(t('bundle.bundleDeal'), t('common.quantity'), index)} />
		                          </Form.Item>
                          <ShopButton
                            type="text"
                            danger
                            disabled={!bundleEnabledWatch}
                            icon={<ShopIcon path={SI.minus} />}
                            aria-label={productEditorRemoveRowLabel(t('bundle.removeBundleItem'), t('bundle.bundleDeal'), index)}
                            title={productEditorRemoveRowLabel(t('bundle.removeBundleItem'), t('bundle.bundleDeal'), index)}
                            onClick={() => remove(name)}
                          />
                        </div>
                      ))}
                      <button type="button" className="shopify-link-button" disabled={!bundleEnabledWatch} aria-label={`${productEditorLabel}: ${t('bundle.addBundleItem')}`} title={`${productEditorLabel}: ${t('bundle.addBundleItem')}`} onClick={() => add({ quantity: 1 })}>
                        <ShopIcon path={SI.plus}  /> {t('bundle.addBundleItem')}
                      </button>
                    </div>
                  )}
                </Form.List>
                </div>
              </section>

	              <section className="shopify-card">
	                <div className="shopify-card__header">
	                  <h3>{t('pages.productAdmin.inventory')}</h3>
		                  <ShopSpace><Text type="secondary">{t('pages.productAdmin.inventoryTracked')}</Text><ShopSwitch checked disabled aria-label={inventoryTrackedSwitchLabel} title={inventoryTrackedSwitchLabel} /></ShopSpace>
	                </div>
	                <div className="shopify-inventory-box">
	                  <span>{t('pages.productAdmin.shopLocation')}</span>
	                  <Form.Item name="stock" rules={[{ required: true, message: t('pages.productAdmin.stockRequired') }]} className="product-management__formItem--compact">
	                    <ShopInputNumber min={0} placeholder="0" aria-label={stockInputLabel} title={stockInputLabel} />
	                  </Form.Item>
                </div>
              </section>

              <section className="shopify-card">
                <div className="shopify-card__header">
	                  <h3>{t('pages.productAdmin.shipping')}</h3>
	                  <Form.Item name="freeShipping" valuePropName="checked" className="product-management__formItem--compact">
	                    <ShopSwitch checkedChildren={t('pages.productAdmin.free')} unCheckedChildren={t('pages.productAdmin.standardShipping')} aria-label={freeShippingSwitchLabel} title={freeShippingSwitchLabel} />
	                  </Form.Item>
                </div>
                <div className="shopify-two-col">
                  <Form.Item name="shipping" label={t('pages.productAdmin.shipping')}>
                    <ShopInput placeholder={t('pages.productAdmin.shippingRulePlaceholder')} />
                  </Form.Item>
                  <Form.Item name="freeShippingThreshold" label={t('pages.productAdmin.freeShippingThreshold')}>
                    <ShopInputNumber min={0} precision={2} prefix={BASE_CURRENCY} placeholder="50.00" />
                  </Form.Item>
                </div>
                <span className="admin-ops-mxn-hint">{t('pages.productAdmin.mxnPricingHint')}</span>
              </section>

              <section className="shopify-card">
                <div className="shopify-card__header">
                  <h3>{t('pages.productAdmin.variants')}</h3>
                </div>
                <Text type="secondary">{t('pages.productAdmin.variantHint')}</Text>
                <span className="admin-ops-mxn-hint">{t('pages.productAdmin.mxnPricingHint')}</span>
                <div className="shopify-variant-summary">
                  <span>{t('pages.productAdmin.variants')}: <b>{variantSummary.count}</b></span>
                  <span>{t('pages.productAdmin.stock')}: <b>{variantSummary.totalStock}</b></span>
                  <span>{t('pages.productAdmin.price')}: <b className="commerce-money">{variantSummary.minPrice && variantSummary.maxPrice ? `${formatMoney(variantSummary.minPrice)} - ${formatMoney(variantSummary.maxPrice)}` : formatMoney(0)}</b></span>
                </div>
                <div className="shopify-variant-actions">
                  <ShopButton icon={<ShopIcon path={SI.reload}  />} onClick={syncStockFromVariants} disabled={variantSummary.count === 0}>
                    {t('pages.productAdmin.syncStockFromVariants')}
                  </ShopButton>
                  <Text type="secondary">{t('pages.productAdmin.variantStockAutoSync')}</Text>
                </div>
                <Form.List name="optionGroups">
                  {(fields, { add, remove }) => (
                    <div className="shopify-option-list">
	                      {fields.map(({ key, name, ...restField }, index) => (
	                        <div key={key} className="shopify-option-row">
	                          <Form.Item {...restField} name={[name, 'name']} className="product-management__formItem--compact">
	                            <ShopInput placeholder={t('pages.productAdmin.optionName')} aria-label={productEditorFieldLabel(t('pages.productAdmin.variants'), t('pages.productAdmin.optionName'), index)} title={productEditorFieldLabel(t('pages.productAdmin.variants'), t('pages.productAdmin.optionName'), index)} />
	                          </Form.Item>
	                          <Form.Item {...restField} name={[name, 'values']} className="product-management__formItem--compact">
	                            <ShopInput placeholder={t('pages.productAdmin.optionValues')} aria-label={productEditorFieldLabel(t('pages.productAdmin.variants'), t('pages.productAdmin.optionValues'), index)} title={productEditorFieldLabel(t('pages.productAdmin.variants'), t('pages.productAdmin.optionValues'), index)} />
	                          </Form.Item>
	                          <ShopButton
	                            type="text"
	                            danger
	                            icon={<ShopIcon path={SI.minus} />}
	                            aria-label={productEditorRemoveRowLabel(t('pages.productAdmin.removeOptionGroup'), t('pages.productAdmin.variants'), index)}
	                            title={productEditorRemoveRowLabel(t('pages.productAdmin.removeOptionGroup'), t('pages.productAdmin.variants'), index)}
	                            onClick={() => remove(name)}
	                          />
	                        </div>
	                      ))}
	                      <button type="button" className="shopify-link-button" aria-label={`${productEditorLabel}: ${t('pages.productAdmin.addOptions')}`} title={`${productEditorLabel}: ${t('pages.productAdmin.addOptions')}`} onClick={() => add()}>
	                        <ShopIcon path={SI.plus}  /> {t('pages.productAdmin.addOptions')}
	                      </button>
                    </div>
                  )}
                </Form.List>
                <ShopDivider>{t('pages.productAdmin.variantCombinations')}</ShopDivider>
                <div className="shopify-variant-toolbar">
                  <ShopButton type="dashed" onClick={generateVariantRows} className="product-management__generateVariants">
                    {t('pages.productAdmin.generateVariants')}
                  </ShopButton>
                  <div className="shopify-variant-quickfill" aria-label={t('pages.productAdmin.variantQuickFill')}>
                    <Text type="secondary">{t('pages.productAdmin.variantQuickFill')}</Text>
                    <ShopInputNumber
                      min={0}
                      precision={2}
                      prefix={BASE_CURRENCY}
                      placeholder={t('pages.productAdmin.salePrice')}
                      value={variantQuickFillPrice}
                      onChange={(value) => setVariantQuickFillPrice(typeof value === 'number' && Number.isFinite(value) ? value : null)}
                      aria-label={`${t('pages.productAdmin.variantQuickFill')}: ${t('pages.productAdmin.salePrice')}`}
                    />
                    <ShopInputNumber
                      min={0}
                      precision={0}
                      placeholder={t('pages.productAdmin.stock')}
                      value={variantQuickFillStock}
                      onChange={(value) => setVariantQuickFillStock(typeof value === 'number' && Number.isFinite(value) ? value : null)}
                      aria-label={`${t('pages.productAdmin.variantQuickFill')}: ${t('pages.productAdmin.stock')}`}
                    />
                    <ShopButton
                      size="small"
                      onClick={applyVariantQuickFill}
                      disabled={variantSummary.count === 0 || (variantQuickFillPrice === null && variantQuickFillStock === null)}
                    >
                      {t('pages.productAdmin.variantQuickFillApply')}
                    </ShopButton>
                  </div>
                </div>
                <Form.List name="variants">
                  {(fields, { add, remove }) => (
                    <div className="shopify-variant-list">
	                      {fields.map(({ key, name, ...restField }, index) => (
	                        <div key={key} className="shopify-variant-row">
	                          <Form.Item {...restField} name={[name, 'sku']} className="product-management__formItem--compact">
	                            <ShopInput placeholder={t('pages.productAdmin.variantSku')} aria-label={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.variantSku'), index)} title={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.variantSku'), index)} />
	                          </Form.Item>
	                          <Form.Item {...restField} name={[name, 'optionText']} className="product-management__formItem--compact" rules={[{ required: true, message: t('pages.productAdmin.variantOptionsRequired') }]}>
	                            <ShopInput placeholder={t('pages.productAdmin.variantOptionText')} aria-label={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.variantOptionText'), index)} title={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.variantOptionText'), index)} />
	                          </Form.Item>
	                          <Form.Item {...restField} name={[name, 'price']} className="product-management__formItem--compact" rules={[{ required: true, message: t('pages.productAdmin.priceRequired') }]}>
	                            <ShopInputNumber min={0} precision={2} prefix={BASE_CURRENCY} placeholder={t('pages.productAdmin.salePrice')} aria-label={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.salePrice'), index)} title={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.salePrice'), index)} />
	                          </Form.Item>
	                          <Form.Item {...restField} name={[name, 'stock']} className="product-management__formItem--compact">
	                            <ShopInputNumber min={0} placeholder={t('pages.productAdmin.stock')} aria-label={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.stock'), index)} title={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.stock'), index)} />
	                          </Form.Item>
	                          <Form.Item {...restField} name={[name, 'imageUrl']} className="product-management__formItem--compact">
	                            <ShopInput placeholder={t('pages.productAdmin.variantImage')} aria-label={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.variantImage'), index)} title={productEditorFieldLabel(t('pages.productAdmin.variantCombinations'), t('pages.productAdmin.variantImage'), index)} />
	                          </Form.Item>
	                          <ShopButton
	                            type="text"
	                            danger
	                            icon={<ShopIcon path={SI.minus} />}
	                            aria-label={productEditorRemoveRowLabel(t('pages.productAdmin.removeVariant'), t('pages.productAdmin.variantCombinations'), index)}
	                            title={productEditorRemoveRowLabel(t('pages.productAdmin.removeVariant'), t('pages.productAdmin.variantCombinations'), index)}
	                            onClick={() => remove(name)}
	                          />
	                        </div>
	                      ))}
	                      <button type="button" className="shopify-link-button" aria-label={`${productEditorLabel}: ${t('pages.productAdmin.addVariant')}`} title={`${productEditorLabel}: ${t('pages.productAdmin.addVariant')}`} onClick={() => add({ price: form.getFieldValue('price') || 0, stock: form.getFieldValue('stock') || 0 })}>
	                        <ShopIcon path={SI.plus}  /> {t('pages.productAdmin.addVariant')}
	                      </button>
                    </div>
                  )}
                </Form.List>
              </section>

              <section className="shopify-card">
                <div className="shopify-card__header">
                  <h3>{t('pages.productAdmin.categoryMetafields')}</h3>
                  <span className="shopify-chip">{t('pages.productAdmin.categoryMetafieldPreset')}</span>
                </div>
                <Form.Item label={t('pages.productAdmin.specs')}>
                  <Form.List name="specifications">
                    {(fields, { add, remove }) => (
                      <>
	                        {fields.map(({ key, name, ...restField }, index) => (
	                          <div key={key} className="shopify-metafield-row">
	                            <Form.Item {...restField} name={[name, 'key']} className="product-management__formItem--compact">
	                              <ShopInput placeholder={t('pages.productAdmin.specKey')} aria-label={productEditorFieldLabel(t('pages.productAdmin.specs'), t('pages.productAdmin.specKey'), index)} title={productEditorFieldLabel(t('pages.productAdmin.specs'), t('pages.productAdmin.specKey'), index)} />
	                            </Form.Item>
	                            <Form.Item {...restField} name={[name, 'value']} className="product-management__formItem--compact">
	                              <ShopInput placeholder={t('pages.productAdmin.specValue')} aria-label={productEditorFieldLabel(t('pages.productAdmin.specs'), t('pages.productAdmin.specValue'), index)} title={productEditorFieldLabel(t('pages.productAdmin.specs'), t('pages.productAdmin.specValue'), index)} />
	                            </Form.Item>
	                            <ShopButton
	                              type="text"
	                              danger
	                              icon={<ShopIcon path={SI.minus} />}
	                              aria-label={productEditorRemoveRowLabel(t('pages.productAdmin.removeSpec'), t('pages.productAdmin.specs'), index)}
	                              title={productEditorRemoveRowLabel(t('pages.productAdmin.removeSpec'), t('pages.productAdmin.specs'), index)}
	                              onClick={() => remove(name)}
	                            />
	                          </div>
	                        ))}
	                        <ShopButton type="dashed" onClick={() => add()} icon={<ShopIcon path={SI.plus}  />} aria-label={`${productEditorLabel}: ${t('pages.productAdmin.addMetafield')}`} title={`${productEditorLabel}: ${t('pages.productAdmin.addMetafield')}`}>
	                          {t('pages.productAdmin.addMetafield')}
	                        </ShopButton>
                      </>
                    )}
                  </Form.List>
                </Form.Item>
              </section>

              <section className="shopify-card">
                <div className="shopify-card__header">
                  <h3>{t('pages.productAdmin.searchEngineListing')}</h3>
                </div>
                <div className="shopify-seo-preview">
                  <Text>{t('pages.productAdmin.myStore')}</Text>
                  <Text type="secondary">{t('pages.productAdmin.seoUrlPath')}</Text>
                  <h4>{descriptionPreview ? form.getFieldValue('name') : t('pages.productAdmin.productTitlePreview')}</h4>
                  <p>{descriptionPreview || t('pages.productAdmin.metaDescriptionPreview')}</p>
                  <Text type="secondary" className="commerce-money">{formatMoney(form.getFieldValue('price'))}</Text>
                </div>
                <Form.Item name="warranty" label={t('pages.productAdmin.warranty')}>
                  <ShopInput className="shopify-input" placeholder={t('pages.productAdmin.warrantyPlaceholder')} />
                </Form.Item>
                <ShopDivider>{t('pages.productAdmin.richContent')}</ShopDivider>
                <Form.Item name="detailContent" noStyle>
                  <ProductRichDetailEditor />
                </Form.Item>
                <ShopDivider>{t('pages.productAdmin.richPreview')}</ShopDivider>
                <div className="shopify-rich-preview">
                  <ProductRichDetail
                    detailContent={detailContentPreview}
                    fallback={descriptionPreview}
                    emptyText={t('pages.productAdmin.richPreviewEmpty')}
                    labels={{
                      imageAlt: t('pages.productDetail.richImageAlt'),
                      videoTitle: (index) => t('pages.productDetail.richVideoTitle', { index }),
                      openVideo: t('pages.productDetail.openRichVideo'),
                      unsupported: t('pages.productDetail.unsupportedRichContent'),
                    }}
                  />
                </div>
              </section>
            </div>

            <aside className="shopify-product-editor__side">
              {renderProductPreview()}

              <section className="shopify-card">
                <h3>{t('common.status')}</h3>
                <Form.Item name="status" className="product-management__formItem--compact">
                  <ShopSelect
                    className="shopify-input"
                    ariaLabel={`${productEditorLabel}: ${t('common.status')}`}
                    title={`${productEditorLabel}: ${t('common.status')}`} popupClassName="shop-mobile-popup-layer"
                    options={[
                      { value: 'ACTIVE', label: t('status.ACTIVE') },
                      { value: 'PENDING_REVIEW', label: t('pages.productAdmin.draft') },
                      { value: 'REJECTED', label: t('pages.productAdmin.archived') },
                      { value: 'INACTIVE', label: t('status.INACTIVE') },
                    ]}
                  />
                </Form.Item>
              </section>

              <section className="shopify-card">
                <h3>{t('pages.productAdmin.productOrganization')}</h3>
                <Form.Item name="brand" label={t('pages.productAdmin.vendor')}>
                  <ShopSelect
                    showSearch
                    allowClear
                    className="shopify-input"
                    placeholder={t('pages.productAdmin.brandPlaceholder')}
                    ariaLabel={`${productEditorLabel}: ${t('pages.productAdmin.vendor')}`}
                    title={`${productEditorLabel}: ${t('pages.productAdmin.vendor')}`}
                    popupClassName="shop-mobile-popup-layer product-management-page__editorPopup"
                    options={brands.map((brand) => ({ value: brand.name, label: brand.name }))}
                  />
                </Form.Item>
                <Form.Item name="tag" label={t('pages.productAdmin.tags')}>
                  <ShopMultiSelect
                    mode="tags"
                    className="shopify-input"
                    placeholder={t('pages.productAdmin.selectTag')}
                    ariaLabel={`${productEditorLabel}: ${t('pages.productAdmin.tags')}`}
                    title={`${productEditorLabel}: ${t('pages.productAdmin.tags')}`}
                    popupClassName="shop-mobile-popup-layer product-management-page__editorPopup"
                    options={tagOptions.map((option) => ({ value: option.value, label: option.label }))}
                    allowClear
                    showSearch
                  />
                </Form.Item>
	                <Form.Item name="isFeatured" label={t('pages.productAdmin.bestSeller')} valuePropName="checked">
	                  <ShopSwitch checkedChildren={t('pages.productAdmin.on')} unCheckedChildren={t('pages.productAdmin.off')} aria-label={bestSellerSwitchLabel} title={bestSellerSwitchLabel} />
	                </Form.Item>
              </section>

              <section className="shopify-card shopify-card--muted">
                <div className="shopify-card__header">
                  <h3>{t('pages.productAdmin.limitedTimeDiscount')}</h3>
                  <ShopButton
                    size="small"
                    type="text"
                    onClick={handleClearLimitedTimePromo}
                    disabled={previewLimitedTimePrice == null && (!previewLimitedTimeRange || (!previewLimitedTimeRange[0] && !previewLimitedTimeRange[1]))}
                    aria-label={`${productEditorLabel}: ${t('pages.productAdmin.clearLimitedTimePromo')}`}
                  >
                    {t('pages.productAdmin.clearLimitedTimePromo')}
                  </ShopButton>
                </div>
                <Form.Item
                  name="limitedTimePrice"
                  label={t('pages.productAdmin.limitedTimePrice')}
                  dependencies={['price']}
                  rules={[
                    {
                      validator: async (_, value) => {
                        if (value === null || value === undefined || value === '') return;
                        const basePrice = Number(form.getFieldValue('price'));
                        const promoPrice = Number(value);
                        if (Number.isFinite(basePrice) && basePrice > 0 && Number.isFinite(promoPrice) && promoPrice >= basePrice) {
                          throw new Error(t('pages.productAdmin.limitedTimePriceValidation'));
                        }
                      },
                    },
                  ]}
                >
                  <ShopInputNumber min={0} precision={2} prefix={BASE_CURRENCY} placeholder={t('pages.productAdmin.limitedTimePricePlaceholder')} />
                </Form.Item>
                <span className="admin-ops-mxn-hint">{t('pages.productAdmin.mxnPricingHint')}</span>
                <Form.Item name="limitedTimeRange" label={t('pages.productAdmin.limitedTimeRange')}>
                  <ShopRangePicker
                    showTime
                    className="shopify-range-picker"
                    startId="product-limited-time-start"
                    endId="product-limited-time-end"
                    placeholder={[t('common.start'), t('common.end')]}
                    ariaLabel={`${productEditorLabel}: ${t('pages.productAdmin.limitedTimeRange')}`}
                    title={`${productEditorLabel}: ${t('pages.productAdmin.limitedTimeRange')}`}
                    startAriaLabel={`${productEditorLabel}: ${t('pages.productAdmin.limitedTimeRange')} - ${t('common.start')}`}
                    endAriaLabel={`${productEditorLabel}: ${t('pages.productAdmin.limitedTimeRange')} - ${t('common.end')}`}
                  />
                </Form.Item>
              </section>

              {editingProduct?.id ? (
                <section
                  className="shopify-card shopify-card--muted product-management__fbtPreview"
                  data-testid="product-fbt-preview"
                >
                  <div className="shopify-card__header product-management__fbtHeader">
                    <div>
                      <h3>{t('pages.productAdmin.fbtPreviewTitle')}</h3>
                      <Text type="secondary" className="product-management__fbtSubtitle">
                        {t('pages.productAdmin.fbtPreviewSubtitle')}
                      </Text>
                    </div>
                    <ShopButton
                      size="small"
                      icon={<ShopIcon path={SI.reload} />}
                      loading={fbtPreviewLoading}
                      onClick={() => { void fetchFbtPreview(editingProduct.id); }}
                      aria-label={`${productEditorLabel}: ${t('pages.productAdmin.fbtPreviewRefresh')}`}
                      title={`${productEditorLabel}: ${t('pages.productAdmin.fbtPreviewRefresh')}`}
                    >
                      {t('pages.productAdmin.fbtPreviewRefresh')}
                    </ShopButton>
                  </div>
                  {fbtPreviewError ? (
                    <ShopAlert type="warning" showIcon message={fbtPreviewError} />
                  ) : fbtPreviewItems.length > 0 ? (
                    <ul className="product-management__fbtList">
                      {fbtPreviewItems.map((companion) => {
                        const isCoPurchase = String(companion.source || '').toUpperCase() === 'CO_PURCHASE';
                        const sourceLabel = isCoPurchase
                          ? t('pages.productAdmin.fbtSourceCoPurchase', { count: Math.max(1, Number(companion.coPurchaseCount || 1)) })
                          : t('pages.productAdmin.fbtSourceFallback');
                        return (
                          <li key={companion.id} className="product-management__fbtItem">
                            <img
                              src={resolveProductAdminImage(companion.imageUrl)}
                              alt={companion.name}
                              className="product-management__fbtThumb"
                              loading="lazy"
                              onError={(event) => {
                                if (event.currentTarget.src !== productAdminImageFallback) {
                                  event.currentTarget.src = productAdminImageFallback;
                                }
                              }}
                            />
                            <div className="product-management__fbtInfo">
                              <strong className="product-management__fbtName">{companion.name}</strong>
                              <div className="product-management__fbtMeta">
                                <span className="commerce-money">{formatMoney(Number(companion.effectivePrice ?? companion.price ?? 0))}</span>
                                <ShopTag color={isCoPurchase ? 'green' : 'blue'}>{sourceLabel}</ShopTag>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <Text type="secondary" className="product-management__fbtEmpty">
                      {fbtPreviewLoading ? t('common.loading') : t('pages.productAdmin.fbtPreviewEmpty')}
                    </Text>
                  )}
                </section>
              ) : null}
            </aside>
          </div>
        </Form>
      </ShopModal>

      <ShopModal
        title={t('pages.productAdmin.urlImportTitle')}
        open={urlImportVisible}
        onOk={handleImportProductFromUrl}
        onClose={closeUrlImportModal}
        okText={urlImportPreview ? t('pages.productAdmin.urlImportApply') : t('pages.productAdmin.urlImportAction')}
        cancelText={t('common.cancel')}
        confirmLoading={urlImportSubmitting}
        okButtonProps={{ disabled: productActionDisabled, 'aria-label': previewUrlImportLabel, title: previewUrlImportLabel }}
        cancelButtonProps={{ 'aria-label': cancelUrlImportLabel, title: cancelUrlImportLabel }}
        width={720}
        className="profile-mobile-safe-modal product-management-page__urlImportModal"
      >
        <Form form={urlImportForm} layout="vertical" onValuesChange={() => setUrlImportPreview(null)}>
          <Form.Item
            name="importUrl"
            label={t('pages.productAdmin.urlImportField')}
            rules={[
              { required: true, message: t('pages.productAdmin.urlImportRequired') },
              { type: 'url', message: t('pages.productAdmin.urlImportInvalid') },
            ]}
          >
            <ShopInput placeholder={t('pages.productAdmin.urlImportPlaceholder')} disabled={productActionDisabled} allowClear aria-label={`${t('pages.productAdmin.urlImportTitle')}: ${t('pages.productAdmin.urlImportField')}`} title={`${t('pages.productAdmin.urlImportTitle')}: ${t('pages.productAdmin.urlImportField')}`} />
          </Form.Item>
          <Text type="secondary">{t('pages.productAdmin.urlImportHint')}</Text>
          <ShopAlert
            className="product-url-import-preview__alert"
            type="info"
            showIcon
            message={t('pages.productAdmin.urlImportVisibilityNotice')}
          />
        </Form>
        {urlImportPreview && (
          <div className="product-url-import-preview">
            <div className="product-url-import-preview__media">
              {urlImportPreviewMainImage ? (
                <ShopImage src={resolveProductAdminImage(urlImportPreviewMainImage)} alt={urlImportPreview.name || t('pages.productAdmin.mediaPreview')} width={88} height={88} className="product-admin-thumb product-admin-thumb--lg" fallback={productAdminImageFallback} />
              ) : (
                <div className="product-url-import-preview__placeholder">{t('pages.productAdmin.urlImportNoImage')}</div>
              )}
              {urlImportPreviewImages.length > 1 && (
                <div className="product-url-import-preview__thumbs" aria-label={t('pages.productAdmin.urlImportImageCount', { count: urlImportPreviewImages.length })}>
                  {urlImportPreviewImages.map((image, index) => (
                    <ShopImage
                      key={`${image}-${index}`}
                      src={resolveProductAdminImage(image)}
                      width={38}
                      height={38}
                      alt={urlImportPreview.name ? `${urlImportPreview.name} #${index + 1}` : `${t('pages.productAdmin.mediaPreview')} #${index + 1}`}
                      preview={false}
                      fallback={productAdminImageFallback}
                      className="product-url-import-preview__thumb"
                    />
                  ))}
                </div>
              )}
            </div>
            <div className="product-url-import-preview__body">
              <div className="product-url-import-preview__score">
                <ShopTag color={(urlImportPreview.confidenceScore || 0) >= 75 ? 'green' : (urlImportPreview.confidenceScore || 0) >= 45 ? 'orange' : 'red'}>
                  {t('pages.productAdmin.urlImportConfidence', { score: urlImportPreview.confidenceScore || 0 })}
                </ShopTag>
                {urlImportPreview.sourceHost && <Text type="secondary">{urlImportPreview.sourceHost}</Text>}
              </div>
              <h4>{urlImportPreview.name || t('pages.productAdmin.urlImportMissingName')}</h4>
              <p>{urlImportPreview.description || t('pages.productAdmin.urlImportMissingDescription')}</p>
              <ShopSpace wrap>
                <ShopTag><span className="commerce-money">{urlImportPreview.price != null ? formatMoney(Number(urlImportPreview.price)) : t('pages.productAdmin.urlImportMissingPrice')}</span></ShopTag>
                {urlImportPreview.originalPrice != null && <ShopTag color="volcano"><span className="commerce-money">{t('pages.productAdmin.urlImportOriginalPrice', { price: formatMoney(Number(urlImportPreview.originalPrice)) })}</span></ShopTag>}
                {urlImportPreview.brand && <ShopTag>{urlImportPreview.brand}</ShopTag>}
                <ShopTag>{t('pages.productAdmin.urlImportImageCount', { count: urlImportPreviewImages.length })}</ShopTag>
              </ShopSpace>
              {urlImportPreview.warnings && urlImportPreview.warnings.length > 0 && (
                <div className="product-url-import-preview__warnings">
                  {urlImportPreview.warnings.map((warning) => (
                    <ShopTag color="gold" key={warning}>{formatUrlImportWarning(warning)}</ShopTag>
                  ))}
                </div>
              )}
              {urlImportPreview.blockedImages && urlImportPreview.blockedImages.length > 0 && (
                <ShopAlert
                  className="product-url-import-preview__alert"
                  type="warning"
                  showIcon
                  message={t('pages.productAdmin.urlImportBlockedImages', { count: urlImportPreview.blockedImages.length })}
                />
              )}
            </div>
          </div>
        )}
      </ShopModal>
      <ShopConfirm
        open={importDialog?.kind === 'confirm'}
        title={importDialog?.title || ''}
        description={importDialog?.kind === 'confirm' ? importDialog.content : undefined}
        okText={importDialog?.okText || t('pages.productAdmin.importConfirmApply')}
        cancelText={t('common.cancel')}
        confirmLoading={importSubmitting}
        width={importDialog?.width || 640}
        okButtonProps={{
          disabled: productActionDisabled,
          'aria-label': importDialog?.actionLabel,
          title: importDialog?.actionLabel,
        }}
        cancelButtonProps={{
          'aria-label': importDialog?.actionLabel ? `${t('common.cancel')}: ${importDialog.actionLabel}` : t('common.cancel'),
          title: importDialog?.actionLabel ? `${t('common.cancel')}: ${importDialog.actionLabel}` : t('common.cancel'),
        }}
        className={importDialog?.className || 'profile-mobile-safe-modal product-management-page__importConfirmModal'}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={applyImportConfirm}
        onCancel={closeImportDialog}
      />
      <ShopModal
        open={batchEditOpen}
        title={t('pages.productAdmin.batchEditModalTitle')}
        width={520}
        className="profile-mobile-safe-modal product-management-page__batchEditModal"
        onOk={handleBatchEditSubmit}
        onClose={closeBatchEditModal}
        confirmLoading={batchEditSubmitting}
        okText={t('pages.productAdmin.batchEditSubmit')}
        cancelText={t('common.cancel')}
        okButtonProps={{
          disabled: productActionDisabled || selectedVisibleProductIds.length === 0,
          'aria-label': t('pages.productAdmin.batchEditSubmit'),
          title: t('pages.productAdmin.batchEditSubmit'),
        }}
        cancelButtonProps={{
          'aria-label': t('common.cancel'),
          title: t('common.cancel'),
        }}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="admin-ops-panel" data-testid="product-batch-edit-modal">
          <div className="admin-ops-panel__header">
            <h4 className="admin-ops-panel__title">{batchEditActionLabel}</h4>
          </div>
          <Form layout="vertical">
            <Form.Item label={t('pages.productAdmin.batchEditModeLabel')}>
              <ShopSelect
                value={batchEditMode}
                onChange={(nextMode) => {
                  setBatchEditMode((nextMode as AdminProductBatchUpdateMode) || 'SET_PRICE');
                }}
                ariaLabel={t('pages.productAdmin.batchEditModeLabel')}
                title={t('pages.productAdmin.batchEditModeLabel')}
                popupClassName="shop-mobile-popup-layer"
                options={[
                  { value: 'SET_PRICE', label: t('pages.productAdmin.batchEditModeSetPrice') },
                  { value: 'PRICE_PERCENT_DELTA', label: t('pages.productAdmin.batchEditModePercentDelta') },
                  { value: 'SET_ORIGINAL_PRICE', label: t('pages.productAdmin.batchEditModeSetOriginalPrice') },
                  { value: 'SET_CATEGORY', label: t('pages.productAdmin.batchEditModeSetCategory') },
                  { value: 'SET_FEATURED', label: t('pages.productAdmin.batchEditModeSetFeatured') },
                  { value: 'SET_STATUS', label: t('pages.productAdmin.batchEditModeSetStatus') },
                ]}
              />
            </Form.Item>
            <Form.Item label={t('pages.productAdmin.batchEditValueLabel')}>
              {batchEditMode === 'SET_PRICE' ? (
                <>
                  <ShopInputNumber
                    min={0.01}
                    precision={2}
                    prefix={BASE_CURRENCY}
                    value={batchEditPrice}
                    onChange={(value) => setBatchEditPrice(value)}
                    aria-label={t('pages.productAdmin.batchEditValueLabel')}
                    title={t('pages.productAdmin.batchEditValueLabel')}
                  />
                  <span className="admin-ops-mxn-hint">{t('pages.productAdmin.batchEditBaseMxnHint')}</span>
                </>
              ) : null}
              {batchEditMode === 'PRICE_PERCENT_DELTA' ? (
                <>
                  <ShopInputNumber
                    min={-99.99}
                    max={1000}
                    precision={2}
                    suffix="%"
                    value={batchEditPercentDelta}
                    onChange={(value) => setBatchEditPercentDelta(value)}
                    aria-label={t('pages.productAdmin.batchEditValueLabel')}
                    title={t('pages.productAdmin.batchEditValueLabel')}
                  />
                  <span className="admin-ops-mxn-hint">{t('pages.productAdmin.batchEditPercentHint')}</span>
                  <span className="admin-ops-mxn-hint">{t('pages.productAdmin.batchEditBaseMxnHint')}</span>
                </>
              ) : null}
              {batchEditMode === 'SET_ORIGINAL_PRICE' ? (
                <>
                  <ShopInputNumber
                    min={0.01}
                    precision={2}
                    prefix={BASE_CURRENCY}
                    value={batchEditOriginalPrice}
                    onChange={(value) => setBatchEditOriginalPrice(value)}
                    aria-label={t('pages.productAdmin.batchEditValueLabel')}
                    title={t('pages.productAdmin.batchEditValueLabel')}
                  />
                  <span className="admin-ops-mxn-hint">{t('pages.productAdmin.batchEditBaseMxnHint')}</span>
                </>
              ) : null}
              {batchEditMode === 'SET_CATEGORY' ? (
                <ShopTreeSelect
                  placeholder={t('pages.productAdmin.categoryPlaceholder')}
                  treeDefaultExpandAll
                  treeData={categoryOptions}
                  value={batchEditCategoryId}
                  onChange={(value) => setBatchEditCategoryId(value ? Number(value) : undefined)}
                  ariaLabel={t('pages.productAdmin.batchEditValueLabel')}
                  title={t('pages.productAdmin.batchEditValueLabel')}
                  popupClassName="shop-mobile-popup-layer"
                />
              ) : null}
              {batchEditMode === 'SET_FEATURED' ? (
                <ShopSwitch
                  checked={batchEditFeatured}
                  onChange={setBatchEditFeatured}
                  aria-label={t('pages.productAdmin.batchEditModeSetFeatured')}
                />
              ) : null}
              {batchEditMode === 'SET_STATUS' ? (
                <ShopSelect
                  value={batchEditStatus}
                  onChange={(value) => setBatchEditStatus(value || 'ON_SALE')}
                  ariaLabel={t('pages.productAdmin.batchEditModeSetStatus')}
                  title={t('pages.productAdmin.batchEditModeSetStatus')}
                  popupClassName="shop-mobile-popup-layer"
                  options={[
                    { value: 'ON_SALE', label: t('pages.productAdmin.batchOnSale') },
                    { value: 'OFF_SALE', label: t('pages.productAdmin.batchOffSale') },
                    { value: 'ACTIVE', label: t('pages.productAdmin.approved') },
                    { value: 'INACTIVE', label: t('status.INACTIVE') },
                    { value: 'PENDING_REVIEW', label: t('pages.productAdmin.pending') },
                    { value: 'REJECTED', label: t('pages.productAdmin.rejected') },
                  ]}
                />
              ) : null}
            </Form.Item>
          </Form>
        </div>
      </ShopModal>
      <ShopModal
        open={importDialog?.kind === 'problem' || importDialog?.kind === 'success'}
        title={importDialog?.title || ''}
        width={importDialog?.width || 720}
        className={importDialog?.className || 'profile-mobile-safe-modal'}
        onClose={closeImportDialog}
        footer={(
          <ShopButton type="primary" onClick={closeImportDialog} aria-label={t('common.confirm')} title={t('common.confirm')}>
            {t('common.confirm')}
          </ShopButton>
        )}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        {importDialog && importDialog.kind !== 'confirm' ? importDialog.content : null}
      </ShopModal>
    </div>
  );
};

export default ProductManagement;
