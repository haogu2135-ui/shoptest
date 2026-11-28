import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.join(__dirname, 'NotificationManagement.tsx'), 'utf8');
const cssSource = fs.readFileSync(path.join(__dirname, 'NotificationManagement.css'), 'utf8');

describe('NotificationManagement readiness checklist guards', () => {
  it('keeps broadcast API error handling typed without broad any usage', () => {
    expect(pageSource).toContain('const isFormValidationError = (error: unknown)');
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).toContain("getApiErrorMessage(error, t('pages.notificationAdmin.sendFailed'), language)");
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('catch (err: any)');
    expect(pageSource).not.toContain('error?.errorFields');
  });

  it('renders all four broadcast readiness signals', () => {
    expect(pageSource).toContain('className="notification-readiness__checks"');
    expect(pageSource).toContain("t('pages.notificationAdmin.checkTitle')");
    expect(pageSource).toContain("t('pages.notificationAdmin.checkContent')");
    expect(pageSource).toContain("t('pages.notificationAdmin.checkLink')");
    expect(pageSource).toContain("t('pages.notificationAdmin.checkHook')");
    expect(pageSource).toContain('readinessSignals.readyCount}/4');
  });

  it('blocks broadcast controls until permissions are verified', () => {
    expect(pageSource).toContain("type PermissionStatus = 'loading' | 'ready' | 'error';");
    expect(pageSource).toContain("const [permissionStatus, setPermissionStatus] = useState<PermissionStatus>('loading');");
    expect(pageSource).toContain("const canBroadcastNotifications = permissionStatus === 'ready'");
    expect(pageSource).toContain('const permissionGateActive = permissionStatus !== \'ready\' || !canBroadcastNotifications || broadcastPending;');
    expect(pageSource).toContain('disabled={permissionGateActive}');
    expect(pageSource).toContain("t('pages.notificationAdmin.permissionLoadFailed')");
    expect(pageSource).toContain("t('pages.notificationAdmin.permissionRetry')");
    expect(pageSource).toContain('disabled');
    expect(pageSource).not.toContain("const canBroadcastNotifications = hasAdminPermission(adminPermissions, currentRole, NOTIFICATIONS_BROADCAST_PERMISSION);");
  });

  it('keeps readiness checks visible instead of a hidden mobile rail', () => {
    const f3519Start = cssSource.indexOf('/* F3519');
    const f3519Css = cssSource.slice(f3519Start);

    expect(f3519Start).toBeGreaterThanOrEqual(0);
    expect(f3519Css).toMatch(/@media \(max-width:\s*560px\)\s*\{[\s\S]*?\.notification-readiness__checks\s*\{[\s\S]*?display:\s*grid\s*!important;/);
    expect(f3519Css).toMatch(/\.notification-readiness__checks\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/);
    expect(f3519Css).toMatch(/\.notification-readiness__checks\s*\{[\s\S]*?overflow-x:\s*visible;/);
    expect(f3519Css).toMatch(/\.notification-readiness__checks\s*\{[\s\S]*?scroll-snap-type:\s*none;/);
    expect(f3519Css).toMatch(/\.notification-readiness__checks\s*\{[\s\S]*?scrollbar-width:\s*auto;/);
    expect(f3519Css).toMatch(/\.notification-readiness__checks\s+\.ant-tag\s*\{[\s\S]*?width:\s*100%;[\s\S]*?max-width:\s*100%;[\s\S]*?min-height:\s*44px;/);
    expect(f3519Css).not.toMatch(/flex-wrap:\s*nowrap/);
    expect(f3519Css).not.toMatch(/overflow-x:\s*auto/);
    expect(f3519Css).not.toMatch(/scrollbar-width:\s*none/);
  });

  it('cancels stale permission reads and ignores unmounted results', () => {
    expect(pageSource).toContain('const permissionsAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('permissionsAbortRef.current?.abort();');
    expect(pageSource).toContain('adminApi.getMyPermissions({ signal: abortController.signal })');
    expect(pageSource).toContain('mountedRef.current = false;');
    expect(pageSource).toContain('if (!isCurrentRequest()) return;');
  });

  it('latches broadcasts and suppresses post-unmount feedback and DOM events', () => {
    expect(pageSource).toContain('const broadcastRef = useRef(false);');
    expect(pageSource).toContain('const [broadcastPending, setBroadcastPending] = useState(false);');
    expect(pageSource).toContain('const permissionGateActive = permissionStatus !== \'ready\' || !canBroadcastNotifications || broadcastPending;');
    expect(pageSource).toContain('if (!mountedRef.current || broadcastRef.current) return;');
    expect(pageSource).toContain('broadcastRef.current = true;');
    expect(pageSource).toContain('if (!mountedRef.current) return;');
    expect(pageSource).toContain('broadcastRef.current = false;');
    expect(pageSource).toContain('disabled={permissionGateActive}');
    expect(pageSource).toContain('if (mountedRef.current) {\n        setSending(false);\n        setBroadcastPending(false);\n      }');
  });

  it('uses dedicated max-length validation copy instead of reusing required-field messages', () => {
    expect(pageSource).toContain("t('pages.notificationAdmin.titleMaxLength'");
    expect(pageSource).toContain("t('pages.notificationAdmin.contentMaxLength'");
    expect(pageSource).not.toContain("{ max: 100, message: t('pages.notificationAdmin.titleRequired') }");
    expect(pageSource).not.toContain("{ max: 5000, message: t('pages.notificationAdmin.contentRequired') }");
  });
});
