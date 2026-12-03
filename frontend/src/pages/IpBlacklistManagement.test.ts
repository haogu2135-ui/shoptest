import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'IpBlacklistManagement.tsx'), 'utf8');

describe('IpBlacklistManagement type-safety contracts', () => {
  it('keeps async error handling typed without broad any usage', () => {
    expect(pageSource).toContain('let listError: unknown = null;');
    expect(pageSource).toContain('let statusError: unknown = null;');
    expect(pageSource).toContain('const isFormValidationError = (error: unknown): error is FormValidationError =>');
    expect(pageSource).toContain('if (isFormValidationError(error)) return;');
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('error?.errorFields');
    expect(pageSource).not.toContain('let listError: any');
    expect(pageSource).not.toContain('let statusError: any');
    expect(pageSource).not.toContain('catch (error: any)');
  });

  it('scopes loading skeleton to initial load, labels selects/modal inputs, and wires filter onPressEnter', () => {
    expect(pageSource).toContain('<ShopSkeleton active paragraph={{ rows: 6 }}');
    expect(pageSource).not.toContain('ShopSpin');
    expect(pageSource).not.toContain('role="status"');
    expect(pageSource).toContain('ariaLabel={statusFilterLabel}');
    expect(pageSource).toContain('ariaLabel={sourceFilterLabel}');
    expect(pageSource).toContain('onPressEnter={() => { void refreshData(); }}');
    expect(pageSource).toContain('maxLength={45}');
    expect(pageSource).toContain('maxLength={500}');
    expect((pageSource.match(/showCount/g) || []).length).toBeGreaterThanOrEqual(2);
    expect(pageSource).toContain("aria-label={`${t('pages.ipBlacklistAdmin.manualBlockTitle')}: ${t('pages.ipBlacklistAdmin.ipAddress')}`}");
    expect(pageSource).toContain("aria-label={`${t('pages.ipBlacklistAdmin.manualBlockTitle')}: ${t('pages.ipBlacklistAdmin.reason')}`}");
  });

  it('cancels stale blacklist/status reads, decouples initial load from language changes, and uses useAdminPermissions', () => {
    expect(pageSource).toContain('const dataAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('dataAbortRef.current?.abort();');
    expect(pageSource).toContain('}, { signal: abortController.signal }).then((listResponse) => {');
    expect(pageSource).toContain('adminApi.getIpBlacklistStatus({ signal: abortController.signal })');
    expect(pageSource).toContain("import { useAdminPermissions } from '../hooks/useAdminPermissions';");
    expect(pageSource).not.toContain('adminApi.getMyPermissions');
    expect(pageSource).toContain('const languageRef = useRef(language);');
    expect(pageSource).toContain('const tRef = useRef(t);');
  });

  it('latches blacklist mutations and suppresses post-unmount feedback and refreshes', () => {
    expect(pageSource).toContain('const mutationRef = useRef(false);');
    expect(pageSource).toContain('const mutationAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('const [mutationPending, setMutationPending] = useState(false);');
    expect(pageSource).toContain('const blacklistActionDisabled = loading || Boolean(listLoadError) || !listSnapshotLoaded || mutationPending;');
    expect(pageSource).toContain('if (!mountedRef.current || mutationRef.current) return;');
    expect(pageSource).toContain('mutationAbortRef.current?.abort();');
    expect(pageSource).toContain('if (!mountedRef.current || abortController.signal.aborted) return;');
    expect(pageSource).toContain('mutationRef.current = false;');
    expect(pageSource).toContain('if (mountedRef.current) {\n        setBlocking(false);\n        setMutationPending(false);\n      }');
    expect(pageSource).toContain('if (mountedRef.current) {\n        setActing(null);\n        setMutationPending(false);\n      }');
    expect(pageSource).toContain('if (mountedRef.current) {\n        setBatchActing(false);\n        setMutationPending(false);\n      }');
    expect(pageSource).toContain('adminApi.blockIpAddress(values, { signal: abortController.signal })');
    expect(pageSource).toContain('adminApi.releaseIpBlacklistEntry(entry.id, { signal: abortController.signal })');
    expect(pageSource).toContain('{ signal: abortController.signal },\n      );');
  });
});
