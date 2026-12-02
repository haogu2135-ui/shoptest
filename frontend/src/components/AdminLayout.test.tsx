const readAdminLayoutSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'AdminLayout.tsx'), 'utf8') as string;
const readAdminLayoutCssSource = () => require('fs').readFileSync(require('path').resolve(__dirname, 'AdminLayout.css'), 'utf8') as string;

export {};

describe('AdminLayout visibility-aware polling', () => {
  it('keeps admin menu filtering typed without broad assertions', () => {
    const source = readAdminLayoutSource();

    expect(source).not.toMatch(/\bas any\b/);
    expect(source).toContain('type AdminMenuItem = {');
    expect(source).toContain('const isAdminMenuItem = (item: AdminMenuItem | null): item is AdminMenuItem => item !== null;');
    expect(source).toContain('const menuItems = useMemo<AdminMenuItem[]>(() => {');
    expect(source).toContain('return items.filter(isAdminMenuItem);');
  });

  it('wraps desktop and mobile admin menus in navigation landmarks', () => {
    const source = readAdminLayoutSource();

    expect(source).toContain('<nav className="admin-layout__navigation" aria-label={t(\'adminLayout.navigation\')}>');
    expect(source).toContain('<nav className="admin-layout__mobileNavigation" aria-label={t(\'adminLayout.navigation\')}>');
    expect(source.indexOf('className="admin-layout__navigation"')).toBeLessThan(source.indexOf('className="admin-layout__menu"'));
    expect(source.indexOf('className="admin-layout__mobileNavigation"')).toBeLessThan(source.indexOf('className="admin-layout__drawerMenu"'));
  });

  it('announces admin loading spinner states as busy status regions', () => {
    const source = readAdminLayoutSource();
    const checkingStart = source.indexOf('if (checking) {');
    const verifyUnavailableStart = source.indexOf('if (verifyUnavailable) {');
    const fallbackStart = source.indexOf('if (!defaultAdminPath || !currentAdminRouteAllowed) {');
    const layoutStart = source.indexOf('<Layout className="admin-layout">', fallbackStart);

    expect(checkingStart).toBeGreaterThan(-1);
    expect(verifyUnavailableStart).toBeGreaterThan(checkingStart);
    expect(fallbackStart).toBeGreaterThan(verifyUnavailableStart);
    expect(layoutStart).toBeGreaterThan(fallbackStart);

    [source.slice(checkingStart, verifyUnavailableStart), source.slice(fallbackStart, layoutStart)].forEach((loadingSource) => {
      expect(loadingSource).toContain('className="admin-layout__loading"');
      expect(loadingSource).toContain('role="status"');
      expect(loadingSource).toContain('aria-live="polite"');
      expect(loadingSource).toContain('aria-busy="true"');
      expect(loadingSource).toContain("aria-label={t('adminLayout.checking')}");
      expect(loadingSource).toContain('<ShopSpin size="large" tip={t(\'adminLayout.checking\')} />');
    });
  });

  it('keeps nested admin routes selected without strict equality-only matching', () => {
    const source = readAdminLayoutSource();

    expect(source).toContain('const isAdminMenuRouteMatch = (pathname: string, menuKey?: string) => (');
    expect(source).toContain('pathname === menuKey || pathname.startsWith(`${menuKey}/`)');
    expect(source).toContain('const currentAdminRouteAllowed = location.pathname === \'/admin\' || Boolean(selectedAdminPath);');
    expect(source).not.toContain('item.key === location.pathname');
  });

  it('persists explicit desktop sidebar collapse preference', () => {
    const source = readAdminLayoutSource();

    expect(source).toContain("const ADMIN_SIDER_COLLAPSED_KEY = 'shop-admin-sider-collapsed';");
    expect(source).toContain("const [collapsed, setCollapsed] = useState(() => getLocalStorageItem(ADMIN_SIDER_COLLAPSED_KEY) === 'true');");
    expect(source).toContain("const handleSiderCollapse = useCallback((nextCollapsed: boolean, collapseType?: 'clickTrigger' | 'responsive') => {");
    expect(source).toContain("if (collapseType !== 'responsive') {");
    expect(source).toContain("setLocalStorageItem(ADMIN_SIDER_COLLAPSED_KEY, nextCollapsed ? 'true' : 'false');");
    expect(source).toContain('onCollapse={handleSiderCollapse}');
    expect(source).not.toContain('onCollapse={setCollapsed}');
    expect(source).not.toContain('const [collapsed, setCollapsed] = useState(false);');
  });

  it('guards admin auth checks against stale responses and aborted navigation', () => {
    const source = readAdminLayoutSource();
    const checkAdminStart = source.indexOf('const checkAdmin = useCallback(async (initial = false) => {');
    const permissionsEffectStart = source.indexOf('useEffect(() => {', source.indexOf('void checkAdmin(initial);'));
    const checkAdminSource = source.slice(checkAdminStart, permissionsEffectStart);

    expect(checkAdminStart).toBeGreaterThan(-1);
    expect(source).toContain('const adminCheckAbortRef = useRef<AbortController | null>(null);');
    expect(checkAdminSource).toContain('adminCheckAbortRef.current?.abort();');
    expect(checkAdminSource).toContain('const controller = new AbortController();');
    expect(checkAdminSource).toContain('userApi.getProfile({ signal: controller.signal })');
    expect(checkAdminSource).toContain('adminApi.getMyPermissions({ bypassCache: true, signal: controller.signal })');
    expect(checkAdminSource).toContain('if (controller.signal.aborted || requestId !== adminCheckRequestRef.current) return;');
    expect(checkAdminSource).toContain('setChecking(false);');
    expect(source).toContain('adminCheckRequestRef.current += 1;');
  });

  it('does not rerun admin permission checks on every route change', () => {
    const source = readAdminLayoutSource();
    const initialCheckEffectStart = source.indexOf('useEffect(() => {\n    const initial = !hasStartedAdminCheckRef.current;');
    const initialCheckEffect = source.slice(initialCheckEffectStart, source.indexOf('useEffect(() => {\n    layoutMountedRef.current = true;', initialCheckEffectStart));
    const refreshEffectStart = source.indexOf('const refreshPermissions = () => {');
    const refreshEffect = source.slice(refreshEffectStart, source.indexOf('useEffect(() => {\n    setMobileNavOpen(false);', refreshEffectStart));

    expect(initialCheckEffectStart).toBeGreaterThan(-1);
    expect(initialCheckEffect).toContain('void checkAdmin(initial);');
    expect(initialCheckEffect).toContain('}, [checkAdmin]);');
    expect(initialCheckEffect).not.toContain('location.pathname');
    expect(refreshEffect).toContain("window.addEventListener('shop:admin-permissions-updated', refreshPermissions);");
    expect(refreshEffect).toContain("document.addEventListener('visibilitychange', refreshVisiblePermissions);");
    expect(refreshEffect).not.toContain('location.pathname');
  });

  it('uses the same login redirect builder for admin logout and failed auth checks', () => {
    const source = readAdminLayoutSource();
    const logoutStart = source.indexOf('const handleLogout = () => {');
    const renderStart = source.indexOf('if (checking) {');
    const logoutSource = source.slice(logoutStart, renderStart);

    expect(logoutStart).toBeGreaterThan(-1);
    expect(logoutSource).toContain("const accessToken = getLocalStorageItem('token');");
    expect(logoutSource).toContain('userApi.logout(refreshToken, accessToken)');
    expect(logoutSource).toContain('navigate(buildLoginUrlFromWindow(), { replace: true });');
    expect(logoutSource).not.toContain("navigate('/login'");
  });

  it('keeps admin shell chrome covered by error boundaries', () => {
    const source = readAdminLayoutSource();

    expect(source.indexOf('<ErrorBoundary homePath="/admin/dashboard" homeLabel={t(\'adminLayout.dashboard\')}>')).toBeLessThan(
      source.indexOf('<nav className="admin-layout__navigation"'),
    );
    expect(source.lastIndexOf('<ErrorBoundary homePath="/admin/dashboard" homeLabel={t(\'adminLayout.dashboard\')}>', source.indexOf('<Header className="admin-layout__header">'))).toBeGreaterThan(-1);
    expect(source).toContain('<ErrorBoundary key={location.pathname} homePath="/admin/dashboard" homeLabel={t(\'adminLayout.dashboard\')}>');
  });

  it('keeps selected menu contrast and tablet z-index ordering guarded', () => {
    const css = readAdminLayoutCssSource();
    const selectedBlocks = Array.from(css.matchAll(/\.admin-layout__menu\.ant-menu-dark \.ant-menu-item-selected \{[^}]+}/g)).map((match) => match[0]);

    expect(selectedBlocks.join('\n')).toContain('#c2410c');
    expect(selectedBlocks.join('\n')).toContain('#9a3412');
    expect(selectedBlocks.join('\n')).not.toContain('#ee4d2d');
    expect(selectedBlocks.join('\n')).not.toContain('#d9481e');
    expect(css).toContain('.admin-layout__header.ant-layout-header {\n  position: sticky;\n  top: 0;\n  z-index: 60;');
    expect(css).toContain('@media (max-width: 991px) {\n  .admin-layout__sider.ant-layout-sider {\n    position: sticky;\n    top: 0;\n    height: 100vh;\n    z-index: 40;');
  });

  it('keeps mobile admin shell controls on commercial touch targets', () => {
    const css = readAdminLayoutCssSource();

    expect(css).toMatch(/@media \(max-width:\s*991px\)[\s\S]*?\.admin-layout__menu\.ant-menu-dark \.ant-menu-item\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/@media \(max-width:\s*991px\)[\s\S]*?\.admin-layout__storeLink,\s*\.admin-layout__header \.ant-btn\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/@media \(max-width:\s*720px\)[\s\S]*?\.admin-layout__content \.ant-modal-footer \.ant-btn\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/@media \(max-width:\s*560px\)[\s\S]*?\.admin-layout__header \.ant-btn,\s*\.admin-layout__storeLink\s*\{[^}]*min-height:\s*44px/);
    expect(css).not.toMatch(/\.admin-layout__(?:storeLink|header|content|menu)[\s\S]{0,120}?min-height:\s*(?:3[0-9]|4[0-3])px/);
  });

  it('does not poll support unread counts while the admin tab is hidden', () => {
    const source = readAdminLayoutSource();

    expect(source).toContain("const adminDocumentIsVisible = () => document.visibilityState !== 'hidden';");
    expect(source).toContain('!adminDocumentIsVisible()');
    expect(source).toContain('const refreshUnreadWhenVisible = () => {');
    expect(source).toContain("document.addEventListener('visibilitychange', refreshUnreadWhenVisible);");
    expect(source).toContain("document.removeEventListener('visibilitychange', refreshUnreadWhenVisible);");
    expect(source).toContain("const supportRouteActive = isAdminMenuRouteMatch(location.pathname, '/admin/support');");
    expect(source).toContain('useVisiblePolling({');
    expect(source).toContain('intervalMs: 15000');
    expect(source).toContain('run: loadSupportUnread');
    expect(source).toContain('&& supportRouteActive');
    expect(source).not.toContain('window.setInterval');
  });

  it('guards in-flight support unread responses after cleanup', () => {
    const source = readAdminLayoutSource();
    const unreadEffectStart = source.indexOf('const loadSupportUnread = useCallback(async () => {');
    const logoutStart = source.indexOf('const handleLogout = () => {');
    const unreadEffectSource = source.slice(unreadEffectStart, logoutStart);

    expect(unreadEffectStart).toBeGreaterThan(-1);
    expect(logoutStart).toBeGreaterThan(unreadEffectStart);
    expect(unreadEffectSource).toContain('const requestSeq = supportUnreadRequestSeqRef.current + 1;');
    expect(unreadEffectSource).toContain('supportUnreadRequestSeqRef.current = requestSeq;');
    expect(unreadEffectSource).toContain('const isCurrentRequest = () => layoutMountedRef.current');
    expect(unreadEffectSource).toContain('if (isCurrentRequest()) setSupportUnread(res.data.count);');
    expect(unreadEffectSource).toContain('if (isCurrentRequest()) {\n        setSupportUnread(0);');
    expect(unreadEffectSource).toContain('adminSupportApi.getUnreadCount({ signal: abortController.signal })');
    expect(source).toContain('supportUnreadAbortRef.current?.abort();');
    expect(unreadEffectSource).toContain('supportUnreadAbortRef.current === abortController');
    expect(unreadEffectSource).not.toContain('window.setInterval');
    expect(unreadEffectSource).not.toContain('window.clearInterval');
  });

  it('clears support unread state when access or verification is unavailable', () => {
    const source = readAdminLayoutSource();
    const unreadEffectStart = source.indexOf('useEffect(() => {\n    if (checking || verifyUnavailable || !canSeeSupport) {');
    const pollingStart = source.indexOf('useVisiblePolling({', unreadEffectStart);
    const unreadEffectSource = source.slice(unreadEffectStart, pollingStart);

    expect(unreadEffectStart).toBeGreaterThan(-1);
    expect(unreadEffectSource).toContain('setSupportUnread(0);');
    expect(unreadEffectSource).toContain('supportUnreadRequestSeqRef.current += 1;');
    expect(unreadEffectSource).toContain('supportUnreadAbortRef.current?.abort();');
    expect(unreadEffectSource).toContain('if (supportRouteActive) return;');
    expect(source).toContain('&& !verifyUnavailable');
  });
  it('uses ShopDrawer for mobile admin navigation without residual ant Drawer', () => {
    const source = readAdminLayoutSource();
    expect(source).toContain('ShopDrawer');
    expect(source).toContain('placement="left"');
    expect(source).toContain('rootClassName="admin-layout__mobileDrawer"');
    expect(source).toContain('bodyClassName="admin-layout__mobileDrawerBody"');
    expect(source).not.toMatch(/import \{[^}]*\bDrawer\b[^}]*\} from 'antd'/);
    expect(source).not.toMatch(/<Drawer\b/);
  });

  it('closes the mobile navigation drawer on native back, exposes a route-synced visible h1, and guards 760px header touch targets', () => {
    const source = readAdminLayoutSource();
    const css = readAdminLayoutCssSource();

    expect(source).toContain("import { useNativeBackHandler } from '../utils/nativeBack';");
    expect(source).toContain('useNativeBackHandler(mobileNavOpen, () => {');
    expect(source).toContain('<h1 className="admin-layout__pageTitle">{activeAdminHeading}</h1>');
    expect(source).not.toContain('<h1 className="admin-layout__srOnly">{activeAdminHeading}</h1>');
    expect(css).toContain('.admin-layout__pageTitle {');
    expect(css).toMatch(/@media \(max-width:\s*760px\)[\s\S]*?\.admin-layout__header \.ant-btn\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/@media \(max-width:\s*760px\)[\s\S]*?\.admin-layout__mobileMenuButton\.ant-btn\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px/);
    expect(css).toMatch(/@media \(max-width:\s*760px\)[\s\S]*?\.admin-layout__storeLink\s*\{[^}]*min-height:\s*44px/);
  });

  it('preserves logged-in customer sessions on non-admin access and provides header breadcrumb, identity, language switcher, module jump, and unique icons', () => {
    const source = readAdminLayoutSource();
    const nonAdminStart = source.indexOf('if (!isAdminRole(effectiveRole)) {');
    const nonAdminEnd = source.indexOf('setLocalStorageItem(\'role\', effectiveRole);', nonAdminStart);
    const nonAdminBranch = source.slice(nonAdminStart, nonAdminEnd);

    expect(nonAdminStart).toBeGreaterThan(-1);
    expect(nonAdminBranch).toContain("message.error(t('adminLayout.noPermission'));");
    expect(nonAdminBranch).toContain("navigate('/', { replace: true });");
    expect(nonAdminBranch).not.toContain('clearStoredAuthSession()');

    expect(source).toContain('admin-layout__breadcrumb');
    expect(source).toContain('data-testid="admin-header-identity"');
    expect(source).toContain('className="admin-layout__langSelect"');
    expect(source).toContain('className="admin-layout__moduleJump"');

    // Distinct icons across previously duplicated sidebar entries & Round 5 RBAC gating
    expect(source).toContain("isSuperAdmin ? { key: '/admin/permissions', icon: <SafetyCertificateOutlined />");
    expect(source).toContain("canSee('audit-logs') ? { key: '/admin/audit-logs', icon: <AuditOutlined />");
    expect(source).toContain("canSee('seckill') ? { key: '/admin/seckill', icon: <ThunderboltOutlined />");
    expect(source).toContain("canSee('traffic-control') ? { key: '/admin/traffic-control', icon: <ControlOutlined />");
    expect(source).toContain("canSee('config-center') ? { key: '/admin/config-center', icon: <CloudSyncOutlined />");
    expect(source).toContain("canSee('docker') && canSee(DOCKER_READ_PERMISSION) ? { key: '/admin/docker', icon: <ContainerOutlined />");
    expect(source).toContain("isSuperAdmin ? { key: '/admin/system', icon: <SettingOutlined />");
  });

  it('organizes admin navigation into five collapsible groups with active-group auto-expand and no inline badge styles', () => {
    const source = readAdminLayoutSource();
    const css = readAdminLayoutCssSource();

    expect(source).toContain("'group:dashboard'");
    expect(source).toContain("'group:catalog'");
    expect(source).toContain("'group:orders'");
    expect(source).toContain("'group:customers'");
    expect(source).toContain("'group:system'");
    expect(source).toContain("t('adminLayout.groupDashboard')");
    expect(source).toContain("t('adminLayout.groupCatalog')");
    expect(source).toContain("t('adminLayout.groupOrders')");
    expect(source).toContain("t('adminLayout.groupCustomers')");
    expect(source).toContain("t('adminLayout.groupSystem')");
    expect(source).toContain('openKeys={collapsed ? undefined : openMenuGroups}');
    expect(source).toContain('openKeys={openMenuGroups}');
    expect(source).toContain('items={groupedMenuItems}');
    expect(source).toContain('className="admin-layout__supportBadge"');
    expect(source).not.toContain('style={{ marginLeft: 8 }}');
    expect(css).toContain('.admin-layout__supportBadge');
    expect(css).toContain('.admin-layout__menu.ant-menu-dark .ant-menu-submenu-title');
  });

  it('widens desktop sidebar and tunes expanded menu padding to prevent nav label ellipsis truncation', () => {
    const source = readAdminLayoutSource();
    const css = readAdminLayoutCssSource();

    const widthMatch = source.match(/<Sider[\s\S]*?width=\{(\d+)\}/);
    expect(widthMatch).not.toBeNull();
    expect(Number(widthMatch?.[1])).toBeGreaterThanOrEqual(252);
    expect(source).toContain('collapsedWidth={72}');
    expect(css).toContain('.admin-layout__menu.ant-menu-dark:not(.ant-menu-inline-collapsed) .ant-menu-submenu-title');
    expect(css).toContain('.admin-layout__menu.ant-menu-dark:not(.ant-menu-inline-collapsed) .ant-menu-sub .ant-menu-item');
    expect(css).not.toMatch(/\.admin-layout__menu\.ant-menu-dark \.ant-menu-item-group-title\s*\{[^}]*font-size:\s*11px/);
  });

  it('wires /admin/inventory under Catalog and demotes header Submit bug to a secondary outline action', () => {
    const source = readAdminLayoutSource();
    const css = readAdminLayoutCssSource();

    expect(source).toContain("'/admin/inventory': 'group:catalog'");
    expect(source).toContain("canSee('products') ? { key: '/admin/inventory', icon: <DatabaseOutlined />, label: t('pages.productAdmin.inventory') } : null");
    expect(source).toMatch(/onClick=\{\(\) => navigate\('\/admin\/bugs\?new=1'\)\}[\s\S]{0,120}?type="default"[\s\S]{0,120}?className="admin-layout__submitBug"/);
    expect(source).not.toMatch(/onClick=\{\(\) => navigate\('\/admin\/bugs\?new=1'\)\}[\s\S]{0,120}?type="primary"/);
    expect(css).toMatch(/\.admin-layout__submitBug\.ant-btn\s*\{[^}]*background:\s*#ffffff;[^}]*box-shadow:\s*none;/);
  });

  it('avoids duplicate alert summary visibilitychange polling and hardens admin-shared-card-table mobile CSS', () => {
    const source = readAdminLayoutSource();
    const sharedCss = require('fs').readFileSync(
      require('path').resolve(__dirname, '../styles/admin-shared.css'),
      'utf8',
    ) as string;

    expect(source).not.toContain('refreshAlertsWhenVisible');
    expect(source).toContain('<Outlet context={adminPermissionsContext} />');
    expect(sharedCss).toContain('.admin-shared-card-table colgroup');
    expect(sharedCss).toContain('.admin-shared-card-table table');
    expect(sharedCss).toContain('table-layout: auto !important;');
    expect(sharedCss).toContain('.admin-shared-card-table .ant-table-tbody');
    expect(sharedCss).toContain(':not(.ant-table-placeholder)');
  });

});
