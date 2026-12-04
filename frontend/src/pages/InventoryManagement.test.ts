import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.resolve(__dirname, 'InventoryManagement.tsx'), 'utf8');

describe('InventoryManagement commercial inventory contracts', () => {
  it('uses the catalog-wide backend aggregate instead of presenting one page as global health', () => {
    expect(source).toContain('adminApi.getInventorySummary({ signal: abortController.signal })');
    expect(source).toContain('setHealth(normalizeInventorySummary(summaryResult.value.data));');
    expect(source).toContain('const [productsResult, summaryResult] = await Promise.allSettled([');
    expect(source).toContain('setLoadError(getApiErrorMessage(summaryResult.reason, t(\'pages.inventoryAdmin.fetchFailed\'), language));');
    expect(source).toContain("reportNonBlockingError('Inventory.fetchSummary', summaryResult.reason);");
    expect(source).not.toContain('deriveInventoryHealth(products)');
    expect(source).toContain('adminApi.adjustProductStock(adjustTarget.id,');
    expect(source).toContain('mode: toBatchStockApiMode(values.mode)');
    expect(source).toContain("level: levelFilter === 'all' ? undefined : levelFilter");
    expect(source).not.toContain('adminApi.updateProduct(');
  });

  it('latches stock adjustments and suppresses post-unmount feedback and refreshes', () => {
    expect(source).toContain('const adjustRef = useRef(false);');
    expect(source).toContain('const [adjustPending, setAdjustPending] = useState(false);');
    expect(source).toContain('if (!mountedRef.current || adjustRef.current || !adjustTarget) return;');
    expect(source).toContain('adjustRef.current = true;');
    expect(source).toContain('if (!mountedRef.current) return;');
    expect(source).toContain('adjustRef.current = false;');
    expect(source).toContain('const actionsDisabled = loading || Boolean(loadError) || !snapshotLoaded || adjustPending;');
    expect(source).toContain('if (mountedRef.current) await fetchInventory();');
    expect(source).toContain('if (mountedRef.current) {\n        setSaving(false);\n        setAdjustPending(false);\n      }');
  });

  it('keeps category loading cancellable across page unmounts', () => {
    const categoryEffectStart = source.lastIndexOf('useEffect(() => {', source.indexOf('adminApi.getProductCategories({ signal: abortController.signal })'));
    const categoryEffect = source.slice(categoryEffectStart, source.indexOf('}, []);', categoryEffectStart));
    expect(categoryEffect).toContain('let disposed = false;');
    expect(categoryEffect).toContain('if (disposed || abortController.signal.aborted) return;');
    expect(categoryEffect).toContain('disposed = true;');
    expect(categoryEffect).toContain('abortController.abort();');
  });
});
