import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'LogManagement.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'LogManagement.css'), 'utf8');

describe('LogManagement mobile RangePicker guards', () => {
  it('keeps log admin API error handling typed without broad any usage', () => {
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.logAdmin.loadFailed'), language)");
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.logAdmin.levelToggleFailed'), language)");
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.logAdmin.downloadFailed'), language)");
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('catch (err: any)');
  });

  it('uses ShopRangePicker for the log export range without ant DatePicker', () => {
    expect(pageSource).toContain('<ShopRangePicker');
    expect(pageSource).toContain('showTime');
    expect(pageSource).toContain('allowClear={false}');
    expect(pageSource).not.toMatch(/<RangePicker\b/);
    expect(pageSource).not.toMatch(/<DatePicker\b/);
    expect(pageSource).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
  });

  it('pins the mobile/tablet log export calendar inside the visible viewport', () => {
    const f3532Start = cssSource.indexOf('/* F3532');
    const f3532Css = cssSource.slice(f3532Start);
    const mobileCss = cssSource.slice(cssSource.indexOf('@media (max-width: 720px)'));

    expect(f3532Start).toBeGreaterThanOrEqual(0);
    expect(mobileCss).toMatch(/\.log-management__download \.ant-picker-input input\s*\{[\s\S]*?font-size:\s*16px;/);
    expect(f3532Css).toMatch(/@media \(max-width:\s*900px\),\s*\(max-height:\s*640px\)\s*\{[\s\S]*?\.log-management__download > div\[role="group"\]:first-child\s*\{[\s\S]*?overflow-x:\s*visible;/);
    expect(f3532Css).toMatch(/\.log-management__download \.ant-picker-range\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;/);
    expect(f3532Css).toMatch(/body \.log-management__rangePopup\.shop-mobile-popup-layer\.ant-picker-dropdown\s*\{[\s\S]*?position:\s*fixed\s*!important;[\s\S]*?top:\s*max\(12px,\s*env\(safe-area-inset-top,\s*0px\)\)\s*!important;[\s\S]*?bottom:\s*auto\s*!important;[\s\S]*?left:\s*max\(8px,\s*env\(safe-area-inset-left,\s*0px\)\)\s*!important;/);
    expect(f3532Css).toMatch(/body \.log-management__rangePopup\.shop-mobile-popup-layer\.ant-picker-dropdown\s*\{[\s\S]*?max-width:\s*calc\(100vw - 16px\)\s*!important;[\s\S]*?max-height:\s*calc\(100dvh - 24px - env\(safe-area-inset-top,\s*0px\) - env\(safe-area-inset-bottom,\s*0px\)\)\s*!important;[\s\S]*?overflow:\s*auto\s*!important;[\s\S]*?z-index:\s*2200\s*!important;/);
    expect(f3532Css).toMatch(/body \.log-management__rangePopup\.shop-mobile-popup-layer \.ant-picker-panel-container,[\s\S]*?body \.log-management__rangePopup\.shop-mobile-popup-layer \.ant-picker-range-wrapper\s*\{[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;[\s\S]*?max-width:\s*100%;[\s\S]*?overflow:\s*auto\s*!important;/);
    expect(f3532Css).toMatch(/body \.log-management__rangePopup\.shop-mobile-popup-layer \.ant-picker-panels\s*\{[\s\S]*?flex-direction:\s*column;[\s\S]*?width:\s*100%;[\s\S]*?min-width:\s*0;/);
  });

  it('cancels stale logger reads, uses useAdminPermissions, starts loading true, and uses downloadBlob', () => {
    expect(pageSource).toContain('const statusAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('statusAbortRef.current?.abort();');
    expect(pageSource).toContain('adminApi.getLogManagementStatus({ loggerName: requestedLogger }, { signal: abortController.signal })');
    expect(pageSource).toContain('useAdminPermissions()');
    expect(pageSource).toContain('const [loading, setLoading] = useState(true);');
    expect(pageSource).toContain("import { downloadBlob } from '../utils/adminDownload';");
    expect(pageSource).not.toContain('URL.revokeObjectURL');
  });

  it('latches log mutations and suppresses post-unmount feedback and download DOM work', () => {
    expect(pageSource).toContain('const actionRef = useRef(false);');
    expect(pageSource).toContain('const [actionPending, setActionPending] = useState(false);');
    expect(pageSource).toContain('if (!mountedRef.current || actionRef.current) return;');
    expect(pageSource).toContain('actionRef.current = true;');
    expect(pageSource).toContain('if (!mountedRef.current) return;');
    expect(pageSource).toContain('actionRef.current = false;');
    expect(pageSource).toContain('const logActionDisabled = loading || Boolean(loadError) || !status || actionPending;');
    expect(pageSource).toContain('range[0].isAfter(range[1])');
    expect(pageSource).not.toContain('ShopTextArea');
    expect(pageSource).not.toContain(' - start`');
    expect(pageSource).not.toContain(' - end`');
  });

  it('uses ShopSkeleton for initial loading, wires onPressEnter, and sets ShopSelect ariaLabel', () => {
    expect(pageSource).toContain('<ShopSkeleton active paragraph={{ rows: 6 }}');
    expect(pageSource).not.toContain('ShopSpin');
    expect(pageSource).not.toContain('role="status"');
    expect(pageSource).toContain('ariaLabel={logLevelSelectLabel}');
    expect(pageSource).toContain('onPressEnter={() => { void loadStatus(loggerName); }}');
    expect(pageSource).toContain('void downloadLogs();');
    expect((pageSource.match(/onPressEnter=/g) || []).length).toBeGreaterThanOrEqual(2);
  });

  it('wires inline log preview with limit selector, truncation alert, monospace viewer, and clipboard copy', () => {
    expect(pageSource).toContain('adminApi.previewLogs({');
    expect(pageSource).toContain("t('pages.logAdmin.previewTitle')");
    expect(pageSource).toContain("t('pages.logAdmin.previewAction')");
    expect(pageSource).toContain("t('pages.logAdmin.previewLimitLabel')");
    expect(pageSource).toContain("t('pages.logAdmin.previewSummary'");
    expect(pageSource).toContain("t('pages.logAdmin.previewTruncated'");
    expect(pageSource).toContain("t('pages.logAdmin.previewEmpty')");
    expect(pageSource).toContain("t('pages.logAdmin.copyPreview')");
    expect(pageSource).toContain("t('pages.logAdmin.copiedPreview')");
    expect(pageSource).toContain('data-testid="log-preview-viewer"');
  });
});
