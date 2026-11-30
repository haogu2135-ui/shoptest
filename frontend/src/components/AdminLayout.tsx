import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layout, Menu, type MenuProps } from 'antd';
import {
  DashboardOutlined, ShopOutlined, AppstoreOutlined, DatabaseOutlined,
  ShoppingOutlined, TeamOutlined, StarOutlined, QuestionCircleOutlined,
  ArrowLeftOutlined, LogoutOutlined, CustomerServiceOutlined, GiftOutlined,
  NotificationOutlined, TagsOutlined, TruckOutlined, SoundOutlined,
  SafetyCertificateOutlined, ApiOutlined, SettingOutlined, CloudSyncOutlined, FileTextOutlined, ThunderboltOutlined, AlertOutlined, StopOutlined, CameraOutlined,
  BugOutlined, MenuOutlined,
} from '@ant-design/icons';
import { Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { clearStoredAuthSession, createApiAbortController, userApi } from '../api';
import { adminApi, adminSupportApi } from '../api/admin';
import { ensureAdminSpanishPack, useLanguage } from '../i18n';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import {
  BUGS_ACCESS_PERMISSIONS,
  BUGS_WRITE_PERMISSION,
  getEffectiveRole,
  isAdminRole,
  isSuperAdminRole,
} from '../utils/roles';
import { getLocalStorageItem, setLocalStorageItem } from '../utils/safeStorage';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { isAuthExpiredError } from '../utils/apiError';
import { useNativeBackHandler } from '../utils/nativeBack';
import ErrorBoundary from './ErrorBoundary';
import SkipToContentLink, { MAIN_CONTENT_ID } from './SkipToContentLink';
import ShopButton from './ShopButton';
import ShopDrawer from './ShopDrawer';
import ShopSpin from './ShopSpin';
import ShopBadge from './ShopBadge';
import ShopTooltip from './ShopTooltip';
import ShopAlert from './ShopAlert';
import ShopSpace from './ShopSpace';
import ShopTypography from './ShopTypography';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import message from './ShopMessage';
import './AdminLayout.css';
import '../styles/admin-table-selection.css';

const { Header, Sider, Content } = Layout;
const Title = ShopTypography.Title;

const isAdminMenuRouteMatch = (pathname: string, menuKey?: string) => (
  Boolean(menuKey) && (pathname === menuKey || pathname.startsWith(`${menuKey}/`))
);

type AdminMenuItem = {
  key: string;
  icon: React.ReactNode;
  label: React.ReactNode;
};

type AdminMenuGroupKey =
  | 'group:dashboard'
  | 'group:catalog'
  | 'group:orders'
  | 'group:customers'
  | 'group:system';

const ADMIN_ROUTE_GROUP_MAP: Record<string, AdminMenuGroupKey> = {
  '/admin/dashboard': 'group:dashboard',
  '/admin/products': 'group:catalog',
  '/admin/inventory': 'group:catalog',
  '/admin/brands': 'group:catalog',
  '/admin/categories': 'group:catalog',
  '/admin/pet-gallery': 'group:catalog',
  '/admin/orders': 'group:orders',
  '/admin/logistics-carriers': 'group:orders',
  '/admin/coupons': 'group:orders',
  '/admin/seckill': 'group:orders',
  '/admin/announcements': 'group:orders',
  '/admin/users': 'group:customers',
  '/admin/support': 'group:customers',
  '/admin/reviews': 'group:customers',
  '/admin/questions': 'group:customers',
  '/admin/notifications': 'group:customers',
  '/admin/permissions': 'group:system',
  '/admin/audit-logs': 'group:system',
  '/admin/alerts': 'group:system',
  '/admin/bugs': 'group:system',
  '/admin/ip-blacklist': 'group:system',
  '/admin/logs': 'group:system',
  '/admin/registry': 'group:system',
  '/admin/config-center': 'group:system',
  '/admin/docker': 'group:system',
  '/admin/traffic-control': 'group:system',
  '/admin/system': 'group:system',
};

const isAdminMenuItem = (item: AdminMenuItem | null): item is AdminMenuItem => item !== null;
const adminDocumentIsVisible = () => document.visibilityState !== 'hidden';
const ADMIN_SIDER_COLLAPSED_KEY = 'shop-admin-sider-collapsed';

const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [checking, setChecking] = useState(true);
  const [collapsed, setCollapsed] = useState(() => getLocalStorageItem(ADMIN_SIDER_COLLAPSED_KEY) === 'true');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [supportUnread, setSupportUnread] = useState(0);
  const [currentRole, setCurrentRole] = useState<string>('');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [verifyUnavailable, setVerifyUnavailable] = useState(false);
  const adminCheckRequestRef = useRef(0);
  const adminCheckAbortRef = useRef<AbortController | null>(null);
  const hasStartedAdminCheckRef = useRef(false);
  const layoutMountedRef = useRef(true);
  const supportUnreadRequestSeqRef = useRef(0);
  const supportUnreadAbortRef = useRef<AbortController | null>(null);
  const { t } = useLanguage();

  const isSuperAdmin = isSuperAdminRole(currentRole);

  const canSee = useCallback(
    (permission: string) => isSuperAdmin || permissions.includes(permission),
    [isSuperAdmin, permissions],
  );
  const canSeeBugs = useMemo(
    () => BUGS_ACCESS_PERMISSIONS.some((permission) => canSee(permission)),
    [canSee],
  );
  const canSubmitBugs = canSee(BUGS_WRITE_PERMISSION);
  const menuItems = useMemo<AdminMenuItem[]>(() => {
    const items: Array<AdminMenuItem | null> = [
      canSee('dashboard') ? { key: '/admin/dashboard', icon: <DashboardOutlined />, label: t('adminLayout.dashboard') } : null,
      canSee('products') ? { key: '/admin/products', icon: <ShopOutlined />, label: t('adminLayout.products') } : null,
      canSee('products') ? { key: '/admin/inventory', icon: <DatabaseOutlined />, label: t('pages.productAdmin.inventory') } : null,
      canSee('brands') ? { key: '/admin/brands', icon: <TagsOutlined />, label: t('adminLayout.brands') } : null,
      canSee('categories') ? { key: '/admin/categories', icon: <AppstoreOutlined />, label: t('adminLayout.categories') } : null,
      canSee('orders') ? { key: '/admin/orders', icon: <ShoppingOutlined />, label: t('adminLayout.orders') } : null,
      canSee('logistics-carriers') ? { key: '/admin/logistics-carriers', icon: <TruckOutlined />, label: t('adminLayout.logisticsCarriers') } : null,
      canSee('users') ? { key: '/admin/users', icon: <TeamOutlined />, label: t('adminLayout.users') } : null,
      canSee('permissions') ? { key: '/admin/permissions', icon: <SafetyCertificateOutlined />, label: t('adminLayout.permissions') } : null,
      canSee('reviews') ? { key: '/admin/reviews', icon: <StarOutlined />, label: t('adminLayout.reviews') } : null,
      canSee('questions') ? { key: '/admin/questions', icon: <QuestionCircleOutlined />, label: t('adminLayout.questions') } : null,
      canSee('coupons') ? { key: '/admin/coupons', icon: <GiftOutlined />, label: t('adminLayout.coupons') } : null,
      canSee('notifications') ? { key: '/admin/notifications', icon: <NotificationOutlined />, label: t('adminLayout.notifications') } : null,
      canSee('announcements') ? { key: '/admin/announcements', icon: <SoundOutlined />, label: t('adminLayout.announcements') } : null,
      canSee('seckill') ? { key: '/admin/seckill', icon: <ThunderboltOutlined />, label: t('adminLayout.seckill') } : null,
      canSee('audit-logs') ? { key: '/admin/audit-logs', icon: <SafetyCertificateOutlined />, label: t('adminLayout.auditLogs') } : null,
      canSee('alerts') ? { key: '/admin/alerts', icon: <AlertOutlined />, label: t('adminLayout.alerts') } : null,
      canSeeBugs ? { key: '/admin/bugs', icon: <BugOutlined />, label: t('adminLayout.bugs') } : null,
      canSee('ip-blacklist') ? { key: '/admin/ip-blacklist', icon: <StopOutlined />, label: t('adminLayout.ipBlacklist') } : null,
      canSee('logs') ? { key: '/admin/logs', icon: <FileTextOutlined />, label: t('adminLayout.logs') } : null,
      canSee('pet-gallery') ? { key: '/admin/pet-gallery', icon: <CameraOutlined />, label: t('adminLayout.petGallery') } : null,
      canSee('registry') ? { key: '/admin/registry', icon: <ApiOutlined />, label: t('adminLayout.registry') } : null,
      canSee('config-center') ? { key: '/admin/config-center', icon: <CloudSyncOutlined />, label: t('adminLayout.configCenter') } : null,
      canSee('docker') ? { key: '/admin/docker', icon: <CloudSyncOutlined />, label: t('adminLayout.docker') } : null,
      canSee('traffic-control') ? { key: '/admin/traffic-control', icon: <ThunderboltOutlined />, label: t('adminLayout.trafficControl') } : null,
      canSee('system') ? { key: '/admin/system', icon: <SettingOutlined />, label: t('adminLayout.system') } : null,
      canSee('support') ? {
        key: '/admin/support',
        icon: <CustomerServiceOutlined />,
        label: (
          <span className="admin-layout__supportMenuLabel">
            {t('adminLayout.support')}
            {supportUnread > 0 ? <ShopBadge count={supportUnread} size="small" className="admin-layout__supportBadge" /> : null}
          </span>
        ),
      } : null,
    ];
    return items.filter(isAdminMenuItem);
  }, [canSee, canSeeBugs, supportUnread, t]);
  const groupedMenuItems = useMemo<NonNullable<MenuProps['items']>>(() => {
    const byGroup: Record<AdminMenuGroupKey, AdminMenuItem[]> = {
      'group:dashboard': [],
      'group:catalog': [],
      'group:orders': [],
      'group:customers': [],
      'group:system': [],
    };
    menuItems.forEach((item) => {
      const groupKey = ADMIN_ROUTE_GROUP_MAP[item.key] || 'group:system';
      byGroup[groupKey].push(item);
    });
    const result: NonNullable<MenuProps['items']> = [];
    if (byGroup['group:dashboard'].length > 0) {
      result.push({
        type: 'group',
        key: 'group:dashboard',
        label: t('adminLayout.groupDashboard'),
        children: byGroup['group:dashboard'],
      });
    }
    const collapsibleGroups: Array<{
      key: Exclude<AdminMenuGroupKey, 'group:dashboard'>;
      label: string;
      icon: React.ReactNode;
    }> = [
      { key: 'group:catalog', label: t('adminLayout.groupCatalog'), icon: <ShopOutlined /> },
      { key: 'group:orders', label: t('adminLayout.groupOrders'), icon: <ShoppingOutlined /> },
      { key: 'group:customers', label: t('adminLayout.groupCustomers'), icon: <TeamOutlined /> },
      { key: 'group:system', label: t('adminLayout.groupSystem'), icon: <SettingOutlined /> },
    ];
    collapsibleGroups.forEach((group) => {
      const children = byGroup[group.key];
      if (children.length === 0) return;
      result.push({
        key: group.key,
        icon: group.icon,
        label: group.label,
        children,
      });
    });
    return result;
  }, [menuItems, t]);
  const defaultAdminPath = menuItems[0]?.key;
  const selectedAdminPath = useMemo(() => {
    const matches = menuItems
      .map((item) => String(item.key))
      .filter((key) => isAdminMenuRouteMatch(location.pathname, key))
      .sort((left, right) => right.length - left.length);
    return matches[0] || '';
  }, [location.pathname, menuItems]);
  const activeMenuGroupKey = useMemo<AdminMenuGroupKey | null>(() => {
    if (!selectedAdminPath) return null;
    const groupKey = ADMIN_ROUTE_GROUP_MAP[selectedAdminPath];
    return groupKey && groupKey !== 'group:dashboard' ? groupKey : null;
  }, [selectedAdminPath]);
  const [openMenuGroups, setOpenMenuGroups] = useState<string[]>(() => {
    const initialGroup = ADMIN_ROUTE_GROUP_MAP[location.pathname];
    return initialGroup && initialGroup !== 'group:dashboard'
      ? [initialGroup]
      : ['group:catalog', 'group:orders'];
  });
  useEffect(() => {
    if (!activeMenuGroupKey) return;
    setOpenMenuGroups((previous) => (
      previous.includes(activeMenuGroupKey) ? previous : [...previous, activeMenuGroupKey]
    ));
  }, [activeMenuGroupKey]);
  const activeAdminHeading = useMemo(() => {
    if (selectedAdminPath === '/admin/support') {
      return t('adminLayout.support');
    }
    const activeItem = menuItems.find((item) => item.key === selectedAdminPath);
    if (activeItem && typeof activeItem.label === 'string') {
      return activeItem.label;
    }
    return t('adminLayout.title');
  }, [menuItems, selectedAdminPath, t]);
  const currentAdminRouteAllowed = location.pathname === '/admin' || Boolean(selectedAdminPath);
  const canSeeSupport = canSee('support');
  const supportRouteActive = isAdminMenuRouteMatch(location.pathname, '/admin/support');
  const handleSiderCollapse = useCallback((nextCollapsed: boolean, collapseType?: 'clickTrigger' | 'responsive') => {
    setCollapsed(nextCollapsed);
    if (collapseType !== 'responsive') {
      setLocalStorageItem(ADMIN_SIDER_COLLAPSED_KEY, nextCollapsed ? 'true' : 'false');
    }
  }, []);

  const checkAdmin = useCallback(async (initial = false) => {
    try {
      await ensureAdminSpanishPack();
    } catch (error) {
      reportNonBlockingError('AdminLayout.ensureAdminSpanishPack', error);
    }
    const requestId = adminCheckRequestRef.current + 1;
    adminCheckRequestRef.current = requestId;
    adminCheckAbortRef.current?.abort();
    const controller = new AbortController();
    adminCheckAbortRef.current = controller;
    const token = getLocalStorageItem('token');
    if (!token) {
      setVerifyUnavailable(false);
      if (initial) message.warning(t('messages.loginRequired'));
      clearStoredAuthSession();
      if (requestId === adminCheckRequestRef.current) {
        setChecking(false);
        adminCheckAbortRef.current = null;
      }
      navigate(buildLoginUrlFromWindow(), { replace: true });
      return;
    }
    try {
      const res = await userApi.getProfile({ signal: controller.signal });
      if (controller.signal.aborted || requestId !== adminCheckRequestRef.current) return;
      setVerifyUnavailable(false);
      const effectiveRole = getEffectiveRole(res.data.role, res.data.roleCode);
      if (!isAdminRole(effectiveRole)) {
        message.error(t('adminLayout.noPermission'));
        clearStoredAuthSession();
        setChecking(false);
        navigate('/', { replace: true });
        return;
      }
      setLocalStorageItem('role', effectiveRole);
      setCurrentRole(effectiveRole);
      const permissionsRes = await adminApi.getMyPermissions({ bypassCache: true, signal: controller.signal });
      if (controller.signal.aborted || requestId !== adminCheckRequestRef.current) return;
      setVerifyUnavailable(false);
      setPermissions(permissionsRes.data.permissions || []);
      setChecking(false);
    } catch (error) {
      if (controller.signal.aborted || requestId !== adminCheckRequestRef.current) return;
      reportNonBlockingError('AdminLayout.checkAdmin', error);
      if (isAuthExpiredError(error)) {
        setVerifyUnavailable(false);
        message.error(t('adminLayout.verifyFailed'));
        clearStoredAuthSession();
        setChecking(false);
        navigate(buildLoginUrlFromWindow(), { replace: true });
        return;
      }
      setVerifyUnavailable(true);
      message.warning(t('adminLayout.verifyUnavailable'));
      setChecking(false);
    } finally {
      if (requestId === adminCheckRequestRef.current && adminCheckAbortRef.current === controller) {
        adminCheckAbortRef.current = null;
      }
    }
  }, [navigate, t]);

  useEffect(() => {
    const initial = !hasStartedAdminCheckRef.current;
    hasStartedAdminCheckRef.current = true;
    void checkAdmin(initial);
  }, [checkAdmin]);

  useEffect(() => {
    layoutMountedRef.current = true;
    return () => {
      layoutMountedRef.current = false;
      adminCheckRequestRef.current += 1;
      adminCheckAbortRef.current?.abort();
      adminCheckAbortRef.current = null;
      supportUnreadRequestSeqRef.current += 1;
      supportUnreadAbortRef.current?.abort();
      supportUnreadAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    const refreshPermissions = () => {
      void checkAdmin(false);
    };
    const refreshVisiblePermissions = () => {
      if (document.visibilityState === 'visible') {
        void checkAdmin(false);
      }
    };
    window.addEventListener('shop:admin-permissions-updated', refreshPermissions);
    document.addEventListener('visibilitychange', refreshVisiblePermissions);
    return () => {
      window.removeEventListener('shop:admin-permissions-updated', refreshPermissions);
      document.removeEventListener('visibilitychange', refreshVisiblePermissions);
    };
  }, [checkAdmin]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useNativeBackHandler(mobileNavOpen, () => {
    setMobileNavOpen(false);
    return true;
  });

  useEffect(() => {
    if (checking) return;
    if (verifyUnavailable) return;
    if (!defaultAdminPath) {
      message.error(t('adminLayout.noPermission'));
      navigate('/', { replace: true });
      return;
    }
    setLocalStorageItem('adminDefaultPath', defaultAdminPath);
    if (location.pathname === '/admin' || !currentAdminRouteAllowed) {
      navigate(defaultAdminPath, { replace: true });
    }
  }, [checking, currentAdminRouteAllowed, defaultAdminPath, location.pathname, navigate, t, verifyUnavailable]);

  const loadSupportUnread = useCallback(async () => {
    if (!layoutMountedRef.current || checking || verifyUnavailable || !canSeeSupport || !adminDocumentIsVisible()) return;
    const requestSeq = supportUnreadRequestSeqRef.current + 1;
    supportUnreadRequestSeqRef.current = requestSeq;
    supportUnreadAbortRef.current?.abort();
    const abortController = createApiAbortController();
    supportUnreadAbortRef.current = abortController;
    const isCurrentRequest = () => layoutMountedRef.current
      && supportUnreadRequestSeqRef.current === requestSeq
      && supportUnreadAbortRef.current === abortController
      && !abortController.signal.aborted;
    try {
      const res = await adminSupportApi.getUnreadCount({ signal: abortController.signal });
      if (isCurrentRequest()) setSupportUnread(res.data.count);
    } catch (error) {
      if (isCurrentRequest()) {
        setSupportUnread(0);
        reportNonBlockingError('AdminLayout.loadSupportUnread', error);
      }
    } finally {
      if (supportUnreadAbortRef.current === abortController) supportUnreadAbortRef.current = null;
    }
  }, [canSeeSupport, checking, verifyUnavailable]);

  useEffect(() => {
    if (checking || verifyUnavailable || !canSeeSupport) {
      supportUnreadRequestSeqRef.current += 1;
      supportUnreadAbortRef.current?.abort();
      supportUnreadAbortRef.current = null;
      setSupportUnread(0);
      return;
    }
    // The visible polling hook owns the immediate request on the support route.
    if (supportRouteActive) return;
    void loadSupportUnread();
    const refreshUnreadWhenVisible = () => {
      if (adminDocumentIsVisible()) void loadSupportUnread();
    };
    document.addEventListener('visibilitychange', refreshUnreadWhenVisible);
    return () => document.removeEventListener('visibilitychange', refreshUnreadWhenVisible);
  }, [canSeeSupport, checking, loadSupportUnread, supportRouteActive, verifyUnavailable]);

  useVisiblePolling({
    enabled: process.env.NODE_ENV !== 'test'
      && !checking
      && !verifyUnavailable
      && canSeeSupport
      && supportRouteActive,
    intervalMs: 15000,
    run: loadSupportUnread,
  });

  const handleLogout = () => {
    const accessToken = getLocalStorageItem('token');
    const refreshToken = getLocalStorageItem('refreshToken');
    void userApi.logout(refreshToken, accessToken).catch((error) => {
      reportNonBlockingError('Admin logout token revoke failed', error);
      message.warning(t('messages.logoutPartialFailure'));
    });
    clearStoredAuthSession();
    navigate(buildLoginUrlFromWindow(), { replace: true });
  };

  if (checking) {
    return (
      <div
        className="admin-layout__loading"
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={t('adminLayout.checking')}
      >
        <ShopSpin size="large" tip={t('adminLayout.checking')} />
      </div>
    );
  }

  if (verifyUnavailable) {
    return (
      <div className="admin-layout__loading admin-layout__loading--recoverable">
        <ShopAlert
          type="warning"
          showIcon
          message={t('adminLayout.verifyUnavailable')}
          description={t('adminLayout.verifyUnavailableDescription')}
          action={(
            <ShopButton
              type="primary"
              onClick={() => {
                setChecking(true);
                setVerifyUnavailable(false);
                void checkAdmin(true);
              }}
            >
              {t('common.retry')}
            </ShopButton>
          )}
        />
      </div>
    );
  }

  if (!defaultAdminPath || !currentAdminRouteAllowed) {
    return (
      <div
        className="admin-layout__loading"
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={t('adminLayout.checking')}
      >
        <ShopSpin size="large" tip={t('adminLayout.checking')} />
      </div>
    );
  }

  return (
    <Layout className="admin-layout">
      <SkipToContentLink />
      <Sider
        collapsible
        collapsed={collapsed}
        onCollapse={handleSiderCollapse}
        breakpoint="lg"
        collapsedWidth={72}
        theme="dark"
        width={268}
        className="admin-layout__sider"
      >
        <div className="admin-layout__brand" title={t('adminLayout.title')}>
          <Title level={4} aria-label={collapsed ? t('adminLayout.titleShort') : undefined}>
            {collapsed ? 'SMX' : t('adminLayout.title')}
          </Title>
        </div>
        <ErrorBoundary homePath="/admin/dashboard" homeLabel={t('adminLayout.dashboard')}>
          <nav className="admin-layout__navigation" aria-label={t('adminLayout.navigation')}>
            <Menu
              theme="dark"
              mode="inline"
              selectedKeys={selectedAdminPath ? [selectedAdminPath] : []}
              openKeys={collapsed ? undefined : openMenuGroups}
              onOpenChange={(keys) => setOpenMenuGroups(keys)}
              items={groupedMenuItems}
              onClick={({ key }) => {
                if (key.startsWith('/admin/')) {
                  navigate(key);
                }
              }}
              className="admin-layout__menu"
            />
          </nav>
        </ErrorBoundary>
      </Sider>
      <ShopDrawer
        placement="left"
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        width={296}
        rootClassName="admin-layout__mobileDrawer"
        bodyClassName="admin-layout__mobileDrawerBody"
        title={t('adminLayout.title')}
        ariaLabel={t('adminLayout.navigation')}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <ErrorBoundary homePath="/admin/dashboard" homeLabel={t('adminLayout.dashboard')}>
          <nav className="admin-layout__mobileNavigation" aria-label={t('adminLayout.navigation')}>
            <Menu
              mode="inline"
              selectedKeys={selectedAdminPath ? [selectedAdminPath] : []}
              openKeys={openMenuGroups}
              onOpenChange={(keys) => setOpenMenuGroups(keys)}
              items={groupedMenuItems}
              onClick={({ key }) => {
                if (key.startsWith('/admin/')) {
                  setMobileNavOpen(false);
                  navigate(key);
                }
              }}
              className="admin-layout__drawerMenu"
            />
          </nav>
        </ErrorBoundary>
      </ShopDrawer>
      <Layout>
        <ErrorBoundary homePath="/admin/dashboard" homeLabel={t('adminLayout.dashboard')}>
          <Header className="admin-layout__header">
            <ShopButton
              icon={<MenuOutlined />}
              onClick={() => setMobileNavOpen(true)}
              type="text"
              className="admin-layout__mobileMenuButton"
              aria-label={t('adminLayout.openMenu')}
              title={t('adminLayout.openMenu')}
            />
            <Link to="/" className="admin-layout__storeLink">
              <ArrowLeftOutlined />
              <span>{t('adminLayout.backStore')}</span>
            </Link>
            <ShopSpace className="admin-layout__headerActions" size={8} wrap>
              {canSeeBugs ? (
                <ShopTooltip title={canSubmitBugs ? undefined : t('adminLayout.noPermission')}>
                  <span className="admin-layout__submitBugWrap">
                    <ShopButton
                      icon={<BugOutlined />}
                      onClick={() => navigate('/admin/bugs?new=1')}
                      type="default"
                      className="admin-layout__submitBug"
                      disabled={!canSubmitBugs}
                    >
                      {t('adminLayout.submitBug')}
                    </ShopButton>
                  </span>
                </ShopTooltip>
              ) : null}
              <ShopButton icon={<LogoutOutlined />} onClick={handleLogout} type="text" danger>
                {t('adminLayout.logout')}
              </ShopButton>
            </ShopSpace>
          </Header>
        </ErrorBoundary>
        <Content id={MAIN_CONTENT_ID} tabIndex={-1} className="admin-layout__content">
          <h1 className="admin-layout__srOnly">{activeAdminHeading}</h1>
          <ErrorBoundary key={location.pathname} homePath="/admin/dashboard" homeLabel={t('adminLayout.dashboard')}>
            <Outlet />
          </ErrorBoundary>
        </Content>
      </Layout>
    </Layout>
  );
};

export default AdminLayout;
