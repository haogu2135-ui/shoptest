const readProductManagementSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'ProductManagement.tsx'), 'utf8') as string;
const readProductManagementStyles = () => require('fs').readFileSync(require('path').resolve(__dirname, 'ProductManagement.css'), 'utf8') as string;

describe('ProductManagement source contracts', () => {
  it('keeps admin import translations and variant merges free of broad assertions', () => {
    const source = readProductManagementSource();

    expect(source).not.toMatch(/\bas any\b/);
    expect(source).toContain("const productImportTranslationParams = (result: Pick<ProductImportResult, 'totalRows' | 'created' | 'updated' | 'failed'>)");
    expect(source).toContain("t('pages.productAdmin.importSummary', productImportTranslationParams(result))");
    expect(source).toContain("t('pages.productAdmin.importPreviewMessage', productImportTranslationParams(preview))");
    expect(source).toContain("t('pages.productAdmin.importSuccess', productImportTranslationParams(result))");
    expect(source).toContain('const existing = existingRows.get(normalizeVariantOptionText(optionText));');
  });

  it('keeps product description input aligned to the backend limit', () => {
    const source = readProductManagementSource();
    const descriptionFieldStart = source.indexOf('name="description"');
    const descriptionField = source.slice(descriptionFieldStart, source.indexOf('</Form.Item>', descriptionFieldStart));

    expect(source).toContain('const PRODUCT_DESCRIPTION_MAX_LENGTH = 1000;');
    expect(descriptionField).toContain('max: PRODUCT_DESCRIPTION_MAX_LENGTH');
    expect(descriptionField).toContain('maxLength={PRODUCT_DESCRIPTION_MAX_LENGTH}');
    expect(descriptionField).toContain('showCount');
    expect(descriptionField).toContain("t('pages.productAdmin.descriptionMaxLength', { count: PRODUCT_DESCRIPTION_MAX_LENGTH })");
  });

  it('keeps product name input aligned to the backend and schema limit', () => {
    const source = readProductManagementSource();
    const nameFieldStart = source.indexOf('name="name"');
    const nameField = source.slice(nameFieldStart, source.indexOf('</Form.Item>', nameFieldStart));

    expect(source).toContain('const PRODUCT_NAME_MAX_LENGTH = 200;');
    expect(nameField).toContain('max: PRODUCT_NAME_MAX_LENGTH');
    expect(nameField).toContain('maxLength={PRODUCT_NAME_MAX_LENGTH}');
    expect(nameField).toContain('showCount');
    expect(nameField).toContain("t('pages.productAdmin.nameMaxLength', { count: PRODUCT_NAME_MAX_LENGTH })");
  });

  it('keeps mobile import controls explicit and recoverable', () => {
    const source = readProductManagementSource();
    const styles = readProductManagementStyles();

    expect(source).toContain("const urlImportActionLabel = `${pageLabel}: ${t('pages.productAdmin.importFromUrl')}`;");
    expect(source).toContain('aria-label={urlImportActionLabel}');
    expect(source).toContain('title={urlImportActionLabel}');
    expect(source).toContain('overlayClassName="product-management-page__importTooltip"');
    expect(styles).toContain('.product-management-page__urlImportModal .ant-modal-footer .ant-btn');
    expect(styles).toContain('white-space: normal;');
    expect(styles).toContain('.product-management-page__importTooltip');
    expect(styles).toContain('max-width: min(360px, calc(100vw - 24px));');
  });

  it('keeps import history collapsible and permission-gated, splits multi-tags, labels readiness scope, and widens table scroll', () => {
    const source = readProductManagementSource();

    expect(source).toContain('const [importHistoryExpanded, setImportHistoryExpanded] = useState(false);');
    expect(source).toContain('{canImportProducts ? (\n      <section className={importHistoryExpanded');
    expect(source).toContain("String(tag || '')\n          .split(',')");
    expect(source).toContain('product-listing-quality__scopeTag');
    expect(source).toContain('scroll={{ x: 1760 }}');
  });

  it('sends explicit null for cleared promo/badge fields, validates bundles & prices, supports variant quick-fill, and removes dead Shopify chrome', () => {
    const source = readProductManagementSource();

    expect(source).toContain('originalPrice: toNullableNumber(rest.originalPrice),');
    expect(source).toContain('discount: toNullableNumber(rest.discount),');
    expect(source).toContain('limitedTimePrice: toNullableNumber(rest.limitedTimePrice),');
    expect(source).toContain('freeShippingThreshold: toNullableNumber(rest.freeShippingThreshold),');
    expect(source).toContain('bestSellerRank: toNullableNumber(rest.bestSellerRank),');
    expect(source).toContain('brand: toNullableText(rest.brand),');
    expect(source).toContain("t('pages.productAdmin.clearDiscount')");
    expect(source).toContain("t('pages.productAdmin.clearLimitedTimePromo')");
    expect(source).toContain("t('pages.productAdmin.originalPriceValidation')");
    expect(source).toContain("t('pages.productAdmin.limitedTimePriceValidation')");
    expect(source).toContain("t('pages.productAdmin.bundleValidationRequired')");
    expect(source).toContain('shopify-bundle-fields--collapsed');
    expect(source).toContain("t('pages.productAdmin.variantQuickFill')");
    expect(source).toContain("t('pages.productAdmin.variantQuickFillApply')");

    expect(source).not.toContain('shopify-inventory-meta');
    expect(source).not.toContain("t('pages.productAdmin.countryOfOrigin')");
    expect(source).not.toContain("t('pages.productAdmin.hsCode')");
    expect(source).not.toContain("t('pages.productAdmin.publishing')");
    expect(source).not.toContain("t('pages.productAdmin.themeTemplate')");
  });

  it('renders Frequently Bought Together merchandising preview inside the edit product modal', () => {
    const source = readProductManagementSource();

    expect(source).toContain('adminApi.getProductBoughtTogether(productId, 4, { signal: abortController.signal })');
    expect(source).toContain('data-testid="product-fbt-preview"');
    expect(source).toContain("t('pages.productAdmin.fbtPreviewTitle')");
    expect(source).toContain("t('pages.productAdmin.fbtPreviewSubtitle')");
    expect(source).toContain("t('pages.productAdmin.fbtPreviewEmpty')");
    expect(source).toContain("t('pages.productAdmin.fbtPreviewFailed')");
    expect(source).toContain("t('pages.productAdmin.fbtSourceCoPurchase'");
    expect(source).toContain("t('pages.productAdmin.fbtSourceFallback')");
    expect(source).toContain("t('pages.productAdmin.fbtPreviewRefresh')");
  });

  it('wires bulk edit modal for price, percent delta, original price, category, and featured with MXN hints', () => {
    const source = readProductManagementSource();

    expect(source).toContain("import { BASE_CURRENCY } from '../utils/market';");
    expect(source).toContain('adminApi.batchUpdateProducts({');
    expect(source).toContain('data-testid="product-batch-edit-modal"');
    expect(source).toContain("t('pages.productAdmin.batchEditButton', { count: selectedVisibleProductIds.length })");
    expect(source).toContain("t('pages.productAdmin.batchEditModalTitle')");
    expect(source).toContain("t('pages.productAdmin.batchEditBaseMxnHint')");
    expect(source).toContain("t('pages.productAdmin.batchEditPercentHint')");
    expect(source).toContain("value: 'SET_PRICE'");
    expect(source).toContain("value: 'PRICE_PERCENT_DELTA'");
    expect(source).toContain("value: 'SET_ORIGINAL_PRICE'");
    expect(source).toContain("value: 'SET_CATEGORY'");
    expect(source).toContain("value: 'SET_FEATURED'");
    expect(source).toContain("value: 'SET_STATUS'");
    expect(source).toContain('adminApi.updateProductFeatured(record.id, !record.isFeatured)');
    expect(source).toContain("handleBatchProductStatus('ON_SALE')");
    expect(source).toContain("handleBatchProductStatus('OFF_SALE')");
    expect(source).toContain('prefix={BASE_CURRENCY}');
  });

  it('uses server-side streaming CSV export with truncation warning and active filters', () => {
    const source = readProductManagementSource();

    expect(source).toContain('adminApi.exportProductsCsv({');
    expect(source).toContain("t('pages.productAdmin.exportTruncated', { count: exportedCount })");
    expect(source).toContain("t('pages.productAdmin.exportFailed')");
    expect(source).toContain('if (response.truncated)');
  });
});
