import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'PermissionManagement.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'PermissionManagement.css'), 'utf8');

describe('PermissionManagement role editor layout guards', () => {
  it('keeps role management API error handling typed without broad any usage', () => {
    expect(pageSource).toContain('const isFormValidationError = (error: unknown)');
    expect(pageSource).toContain('} catch (err: unknown) {');
    expect(pageSource).toContain("getApiErrorMessage(err, t('pages.permissions.fetchFailed'), language)");
    expect(pageSource).toContain("getApiErrorMessage(err, t('messages.saveFailed'), language)");
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('catch (err: any)');
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('err?.errorFields');
  });

  it('renders grouped module permission checklists with select-all, status selector, collapsible summary, API auth check, and safe CSV export', () => {
    expect(pageSource).toContain('className="profile-mobile-safe-modal permission-management-page__modal"');
    expect(pageSource).toContain('width={720}');
    expect(pageSource).toContain('PERMISSION_GROUPS.map');
    expect(pageSource).toContain('toggleGroupPermissions');
    expect(pageSource).toContain('className="permission-management-page__permissionGrid"');
    expect(pageSource).toContain('name="status"');
    expect(pageSource).toContain('adminApi.getMyPermissions({ signal: abortController.signal })');
    expect(pageSource).not.toContain("getLocalStorageItem('role')");
    expect(pageSource).toContain('csvRow(row)');
    expect(pageSource).toContain('COLLAPSED_PERMISSION_TAG_LIMIT = 8');
    expect(cssSource).toContain('vertical-align: top;');
    expect(pageSource).toContain('okButtonProps');
    expect(pageSource).toContain('cancelButtonProps');
  });

  it('keeps the role editor viewport bounded outside mobile breakpoints', () => {
    const f3518Start = cssSource.indexOf('/* F3518');
    const nextMobileMedia = cssSource.indexOf('@media (max-width: 720px)', f3518Start);
    const f3518Css = cssSource.slice(f3518Start, nextMobileMedia);

    expect(f3518Start).toBeGreaterThanOrEqual(0);
    expect(nextMobileMedia).toBeGreaterThan(f3518Start);
    expect(f3518Css).toMatch(/\.permission-management-page__modal\s*\{[\s\S]*?top:\s*max\(24px,\s*env\(safe-area-inset-top,\s*0px\)\);/);
    expect(f3518Css).toMatch(/\.permission-management-page__modal\s+\.ant-modal-content(?:,[\s\S]*?)?\s*\{[\s\S]*?max-height:\s*calc\(100dvh - 48px - env\(safe-area-inset-top,\s*0px\) - env\(safe-area-inset-bottom,\s*0px\)\);/);
    expect(f3518Css).toMatch(/\.permission-management-page__modal\s+\.ant-modal-content(?:,[\s\S]*?)?\s*\{[\s\S]*?display:\s*flex;[\s\S]*?flex-direction:\s*column;/);
    expect(f3518Css).toMatch(/\.permission-management-page__modal\s+\.ant-modal-body(?:,[\s\S]*?)?\s*\{[\s\S]*?flex:\s*1 1 auto;[\s\S]*?overflow-y:\s*auto;/);
    expect(f3518Css).toMatch(/\.permission-management-page__modal\s+\.ant-modal-footer(?:,[\s\S]*?)?\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?bottom:\s*0;/);
    expect(f3518Css).toContain('.shop-modal__content');
    expect(f3518Css).toContain('.shop-modal__body');
    expect(f3518Css).toContain('.shop-modal__footer');
    expect(f3518Css).not.toContain('@media');
  });
});

describe('PermissionManagement async state guards', () => {
  it('guards role list setState calls against unmount and stale responses', () => {
    expect(pageSource).toContain('const mountedRef = useRef(true);');
    expect(pageSource).toContain('const roleFetchSeqRef = useRef(0);');
    expect(pageSource).toContain('const requestSeq = roleFetchSeqRef.current + 1;');
    expect(pageSource).toMatch(/const isCurrentRequest = \(\) => mountedRef\.current\s*&& roleFetchSeqRef\.current === requestSeq\s*&& !abortController\.signal\.aborted;/);
    expect(pageSource).toContain('mountedRef.current = false;');
    expect(pageSource).toContain('roleFetchSeqRef.current += 1;');

    // In-flight role requests are aborted rather than left running after
    // unmount or after a newer refresh supersedes them.
    expect(pageSource).toContain('const roleAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('const abortController = createApiAbortController();');
    expect(pageSource).toContain('adminApi.getRoles({ signal: abortController.signal })');
    expect(pageSource).toMatch(/roleFetchSeqRef\.current \+= 1;\s*roleAbortRef\.current\?\.abort\(\);/);

    const loadBody = pageSource.slice(
      pageSource.indexOf('const loadRoles = useCallback'),
      pageSource.indexOf('}, [language, t]);'),
    );
    expect(loadBody).toContain('if (!isCurrentRequest()) return;\n      setRoleLoadError(null);');
    expect(loadBody).toMatch(/const shouldUpdateLoading = isCurrentRequest\(\);[\s\S]*?if \(shouldUpdateLoading\) \{\s*setLoading\(false\);/);
    expect(loadBody).not.toMatch(/\}\s*catch \(err: unknown\) \{\s*const errorMessage/);
  });

  it('latches role saves and suppresses post-unmount feedback and cleanup', () => {
    expect(pageSource).toContain('const savingRef = useRef(false);');
    expect(pageSource).toContain('if (!mountedRef.current || savingRef.current) return;');
    expect(pageSource).toContain('savingRef.current = true;');
    expect(pageSource).toContain('if (!mountedRef.current) return;');
    expect(pageSource).toContain('await loadRoles();');
    expect(pageSource).toContain('savingRef.current = false;');
    expect(pageSource).toContain('if (mountedRef.current) setSaving(false);');
  });

  it('enforces field length counters, deactivation warning confirmation, modal closeLabel, and filtered empty reset', () => {
    expect(pageSource).toContain('maxLength={50} showCount');
    expect(pageSource).toContain('maxLength={100} showCount');
    expect(pageSource).toContain('maxLength={500} showCount');
    expect(pageSource).toContain("closeLabel={t('pages.permissions.closeRoleModal')}");
    expect(pageSource).toContain("t('pages.permissions.deactivateRoleWarningTitle')");
    expect(pageSource).toContain("t('pages.permissions.deactivateRoleWarning')");
    expect(pageSource).toContain('<ShopConfirm');
    expect(pageSource).toContain("t('common.filteredEmptyTitle')");
    expect(pageSource).toContain("t('common.resetFilters')");
  });

  it('excludes super-admin-only permissions and includes loyalty permissions for custom roles', () => {
    expect(pageSource).toContain('LOYALTY_PAGE_PERMISSION,');
    expect(pageSource).toContain('LOYALTY_ADJUST_PERMISSION,');
    expect(pageSource).toContain('SYSTEM_PAGE_PERMISSION,');
    expect(pageSource).toContain('SYSTEM_STATUS_PERMISSION,');
    expect(pageSource).not.toContain("const LOYALTY_PAGE_PERMISSION = 'loyalty';");
    expect(pageSource).not.toContain("const LOYALTY_ADJUST_PERMISSION = 'loyalty:adjust';");
    expect(pageSource).toMatch(/const CUSTOM_ROLE_EXCLUDED_PERMISSIONS = new Set<string>\(\[\s*PERMISSIONS_PAGE_PERMISSION,\s*SYSTEM_PAGE_PERMISSION,\s*SYSTEM_STATUS_PERMISSION,\s*\]\);/);
    expect(pageSource).toContain("[LOYALTY_PAGE_PERMISSION]: 'adminLayout.loyalty'");
    expect(pageSource).toContain("[LOYALTY_ADJUST_PERMISSION]: 'adminLayout.loyaltyAdjustActions'");
    expect(pageSource).toContain("prefixes: ['users', 'loyalty', 'support', 'reviews', 'questions', 'notifications']");
    expect(pageSource).toContain('!CUSTOM_ROLE_EXCLUDED_PERMISSIONS.has(permission)');
  });
});
