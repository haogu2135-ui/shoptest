import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layout, Menu, type MenuProps } from 'antd';
import {
  DashboardOutlined, ShopOutlined, AppstoreOutlined, DatabaseOutlined,
  ShoppingOutlined, TeamOutlined, StarOutlined, QuestionCircleOutlined,
  ArrowLeftOutlined, LogoutOutlined, CustomerServiceOutlined, GiftOutlined,
  NotificationOutlined, TagsOutlined, TruckOutlined, SoundOutlined,
  SafetyCertificateOutlined, AuditOutlined, ApiOutlined, SettingOutlined, CloudSyncOutlined, ContainerOutlined,
  FileTextOutlined, ThunderboltOutlined, ControlOutlined, AlertOutlined, StopOutlined, CameraOutlined,
  BugOutlined, MenuOutlined, GlobalOutlined, SearchOutlined, UserOutlined, CrownOutlined,
} from '@ant-design/icons';
import { Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { clearStoredAuthSession, createApiAbortController, userApi } from '../api';
import { adminApi, adminSupportApi } from '../api/admin';
import type { Order, Product, User } from '../types';
import {
  ensureAdminSpanishPack,
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
  useLanguage,
  type Language,
} from '../i18n';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import {
  BUGS_ACCESS_PERMISSIONS,
  BUGS_WRITE_PERMISSION,
  DOCKER_READ_PERMISSION,
  LOYALTY_PAGE_PERMISSION,
  REGISTRY_STATUS_PERMISSION,
  getEffectiveRole,
  isAdminRole,
  isSuperAdminRole,
  roleColor,
  roleLabelKey,
} from '../utils/roles';
import { getLocalStorageItem, setLocalStorageItem } from '../utils/safeStorage';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { isAuthExpiredError } from '../utils/apiError';
import { useNativeBackHandler } from '../utils/nativeBack';
import ErrorBoundary from './ErrorBoundary';
import SkipToContentLink, { MAIN_CONTENT_ID } from './SkipToContentLink';
import ShopButton from './ShopButton';
import ShopDrawer from './ShopDrawer';
import ShopModal from './ShopModal';
import ShopSpin from './ShopSpin';
import ShopBadge from './ShopBadge';
import ShopTooltip from './ShopTooltip';
import ShopAlert from './ShopAlert';
import ShopSelect from './ShopSelect';
import ShopSpace from './ShopSpace';
import ShopTag from './ShopTag';
import ShopTypography from './ShopTypography';
import { useVisiblePolling } from '../hooks/useVisiblePolling';
import type { AdminPermissionsContextValue } from '../hooks/useAdminPermissions';
import message from './ShopMessage';
import './AdminLayout.css';
import '../styles/admin-table-selection.css';
import '../styles/admin-shared.css';

const COMMAND_PALETTE_LISTBOX_ID = 'admin-command-palette-listbox';
const buildCommandOptionDomId = (itemId: string) => `admin-command-option-${itemId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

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
  '/admin/loyalty': 'group:customers',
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
const COMMAND_PALETTE_DEBOUNCE_MS = 220;
const COMMAND_PALETTE_ENTITY_LIMIT = 5;

type CommandPaletteSectionKey = 'modules' | 'orders' | 'users' | 'products';
type CommandPaletteItem = {
  id: string;
  section: CommandPaletteSectionKey;
  title: string;
  subtitle?: string;
  route: string;
};

const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [checking, setChecking] = useState(true);
  const [collapsed, setCollapsed] = useState(() => getLocalStorageItem(ADMIN_SIDER_COLLAPSED_KEY) === 'true');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [supportUnread, setSupportUnread] = useState(0);
  const [openAlertCount, setOpenAlertCount] = useState(0);
  const [criticalAlertCount, setCriticalAlertCount] = useState(0);
  const [currentRole, setCurrentRole] = useState<string>('');
  const [adminIdentity, setAdminIdentity] = useState<string>(() => getLocalStorageItem('username') || '');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [verifyUnavailable, setVerifyUnavailable] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandActiveIndex, setCommandActiveIndex] = useState(0);
  const [commandSearching, setCommandSearching] = useState(false);
  const [commandOrders, setCommandOrders] = useState<Order[]>([]);
  const [commandUsers, setCommandUsers] = useState<User[]>([]);
  const [commandProducts, setCommandProducts] = useState<Product[]>([]);
  const adminCheckRequestRef = useRef(0);
  const adminCheckAbortRef = useRef<AbortController | null>(null);
  const hasStartedAdminCheckRef = useRef(false);
  const layoutMountedRef = useRef(true);
  const supportUnreadRequestSeqRef = useRef(0);
  const supportUnreadAbortRef = useRef<AbortController | null>(null);
  const alertSummaryRequestSeqRef = useRef(0);
  const alertSummaryAbortRef = useRef<AbortController | null>(null);
  const commandSearchSeqRef = useRef(0);
  const commandSearchAbortRef = useRef<AbortController | null>(null);
  const { t, language, setLanguage } = useLanguage();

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
      canSee(LOYALTY_PAGE_PERMISSION) ? { key: '/admin/loyalty', icon: <CrownOutlined />, label: t('adminLayout.loyaltyNav') } : null,
      isSuperAdmin ? { key: '/admin/permissions', icon: <SafetyCertificateOutlined />, label: t('adminLayout.permissions') } : null,
      canSee('reviews') ? { key: '/admin/reviews', icon: <StarOutlined />, label: t('adminLayout.reviews') } : null,
      canSee('questions') ? { key: '/admin/questions', icon: <QuestionCircleOutlined />, label: t('adminLayout.questions') } : null,
      canSee('coupons') ? { key: '/admin/coupons', icon: <GiftOutlined />, label: t('adminLayout.coupons') } : null,
      canSee('notifications') ? { key: '/admin/notifications', icon: <NotificationOutlined />, label: t('adminLayout.notifications') } : null,
      canSee('announcements') ? { key: '/admin/announcements', icon: <SoundOutlined />, label: t('adminLayout.announcements') } : null,
      canSee('seckill') ? { key: '/admin/seckill', icon: <ThunderboltOutlined />, label: t('adminLayout.seckill') } : null,
      canSee('audit-logs') ? { key: '/admin/audit-logs', icon: <AuditOutlined />, label: t('adminLayout.auditLogs') } : null,
      canSee('alerts') ? {
        key: '/admin/alerts',
        icon: <AlertOutlined />,
        label: (
          <span className="admin-layout__alertsMenuLabel">
            {t('adminLayout.alerts')}
            {openAlertCount > 0 ? <ShopBadge count={openAlertCount} size="small" className="admin-layout__alertsBadge" /> : null}
          </span>
        ),
      } : null,
      canSeeBugs ? { key: '/admin/bugs', icon: <BugOutlined />, label: t('adminLayout.bugs') } : null,
      canSee('ip-blacklist') ? { key: '/admin/ip-blacklist', icon: <StopOutlined />, label: t('adminLayout.ipBlacklist') } : null,
      canSee('logs') ? { key: '/admin/logs', icon: <FileTextOutlined />, label: t('adminLayout.logs') } : null,
      canSee('pet-gallery') ? { key: '/admin/pet-gallery', icon: <CameraOutlined />, label: t('adminLayout.petGallery') } : null,
      canSee('registry') && canSee(REGISTRY_STATUS_PERMISSION) ? { key: '/admin/registry', icon: <ApiOutlined />, label: t('adminLayout.registry') } : null,
      canSee('config-center') ? { key: '/admin/config-center', icon: <CloudSyncOutlined />, label: t('adminLayout.configCenter') } : null,
      canSee('docker') && canSee(DOCKER_READ_PERMISSION) ? { key: '/admin/docker', icon: <ContainerOutlined />, label: t('adminLayout.docker') } : null,
      canSee('traffic-control') ? { key: '/admin/traffic-control', icon: <ControlOutlined />, label: t('adminLayout.trafficControl') } : null,
      isSuperAdmin ? { key: '/admin/system', icon: <SettingOutlined />, label: t('adminLayout.system') } : null,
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
  }, [canSee, canSeeBugs, isSuperAdmin, openAlertCount, supportUnread, t]);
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
    if (selectedAdminPath === '/admin/alerts') {
      return t('adminLayout.alerts');
    }
    const activeItem = menuItems.find((item) => item.key === selectedAdminPath);
    if (activeItem && typeof activeItem.label === 'string') {
      return activeItem.label;
    }
    return t('adminLayout.title');
  }, [menuItems, selectedAdminPath, t]);
  const groupLabelByKey = useMemo<Record<AdminMenuGroupKey, string>>(() => ({
    'group:dashboard': t('adminLayout.groupDashboard'),
    'group:catalog': t('adminLayout.groupCatalog'),
    'group:orders': t('adminLayout.groupOrders'),
    'group:customers': t('adminLayout.groupCustomers'),
    'group:system': t('adminLayout.groupSystem'),
  }), [t]);
  const activeGroupLabel = useMemo(() => {
    if (!selectedAdminPath) return '';
    const groupKey = ADMIN_ROUTE_GROUP_MAP[selectedAdminPath];
    return groupKey ? groupLabelByKey[groupKey] : '';
  }, [groupLabelByKey, selectedAdminPath]);
  const moduleSearchOptions = useMemo(() => menuItems.map((item) => {
    const textLabel = item.key === '/admin/support'
      ? t('adminLayout.support')
      : item.key === '/admin/alerts'
        ? t('adminLayout.alerts')
        : typeof item.label === 'string'
          ? item.label
          : item.key;
    const groupKey = ADMIN_ROUTE_GROUP_MAP[item.key] || 'group:system';
    const groupLabel = groupLabelByKey[groupKey];
    return {
      value: item.key,
      label: groupLabel && groupLabel !== textLabel ? `${textLabel} · ${groupLabel}` : textLabel,
    };
  }), [groupLabelByKey, menuItems, t]);
  const languageOptions = useMemo(() => SUPPORTED_LANGUAGES.map((code) => ({
    value: code,
    label: LANGUAGE_LABELS[code],
  })), []);
  const handleQuickModuleJump = useCallback((nextRoute: string | undefined) => {
    if (nextRoute && nextRoute.startsWith('/admin/')) {
      setMobileNavOpen(false);
      navigate(nextRoute);
    }
  }, [navigate]);
  const handleLanguageChange = useCallback((nextLang: string | undefined) => {
    if (nextLang && (SUPPORTED_LANGUAGES as readonly string[]).includes(nextLang)) {
      setLanguage(nextLang as Language);
    }
  }, [setLanguage]);
  const currentAdminRouteAllowed = location.pathname === '/admin' || Boolean(selectedAdminPath);
  const canSeeSupport = canSee('support');
  const canSeeAlerts = canSee('alerts');
  const supportRouteActive = isAdminMenuRouteMatch(location.pathname, '/admin/support');
  const handleSiderCollapse = useCallback((nextCollapsed: boolean, collapseType?: 'clickTrigger' | 'responsive') => {
    setCollapsed(nextCollapsed);
    if (collapseType !== 'responsive') {
      setLocalStorageItem(ADMIN_SIDER_COLLAPSED_KEY, nextCollapsed ? 'true' : 'false');
    }
  }, []);

  const closeCommandPalette = useCallback(() => {
    setCommandPaletteOpen(false);
    commandSearchSeqRef.current += 1;
    commandSearchAbortRef.current?.abort();
    commandSearchAbortRef.current = null;
    setCommandSearching(false);
  }, []);

  const openCommandPalette = useCallback(() => {
    setCommandQuery('');
    setCommandOrders([]);
    setCommandUsers([]);
    setCommandProducts([]);
    setCommandActiveIndex(0);
    setCommandSearching(false);
    setCommandPaletteOpen(true);
  }, []);

  const selectCommandPaletteItem = useCallback((item: CommandPaletteItem) => {
    closeCommandPalette();
    setMobileNavOpen(false);
    navigate(item.route);
  }, [closeCommandPalette, navigate]);

  const trimmedCommandQuery = commandQuery.trim();
  const canSearchOrders = canSee('orders');
  const canSearchUsers = canSee('users');
  const canSearchProducts = canSee('products');

  const commandPaletteItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [];
    const normalizedQuery = trimmedCommandQuery.toLowerCase();
    const matchedModules = moduleSearchOptions
      .filter((option) => (
        !normalizedQuery
        || option.label.toLowerCase().includes(normalizedQuery)
        || option.value.toLowerCase().includes(normalizedQuery)
      ))
      .slice(0, 8);
    matchedModules.forEach((option) => {
      items.push({
        id: `module:${option.value}`,
        section: 'modules',
        title: option.label,
        route: option.value,
      });
    });
    if (trimmedCommandQuery.length >= 2) {
      commandOrders.slice(0, COMMAND_PALETTE_ENTITY_LIMIT).forEach((order) => {
        const orderKeyword = order.orderNo || String(order.id);
        const subtitle = [
          order.status,
          order.customerDisplayName || order.customerEmail || order.customerUsername,
        ].filter(Boolean).join(' · ');
        items.push({
          id: `order:${order.id}`,
          section: 'orders',
          title: order.orderNo ? `#${order.orderNo}` : `#${order.id}`,
          subtitle: subtitle || undefined,
          route: `/admin/orders?keyword=${encodeURIComponent(orderKeyword)}`,
        });
      });
      commandUsers.slice(0, COMMAND_PALETTE_ENTITY_LIMIT).forEach((user) => {
        const userKeyword = user.email || user.username || String(user.id);
        const subtitle = [user.email, user.role].filter(Boolean).join(' · ');
        items.push({
          id: `user:${user.id}`,
          section: 'users',
          title: user.username || user.email || `#${user.id}`,
          subtitle: subtitle || undefined,
          route: `/admin/users?keyword=${encodeURIComponent(userKeyword)}`,
        });
      });
      commandProducts.slice(0, COMMAND_PALETTE_ENTITY_LIMIT).forEach((product) => {
        const productKeyword = product.name || String(product.id);
        const subtitle = [product.brand, product.status].filter(Boolean).join(' · ');
        items.push({
          id: `product:${product.id}`,
          section: 'products',
          title: product.name || `#${product.id}`,
          subtitle: subtitle || undefined,
          route: `/admin/inventory?keyword=${encodeURIComponent(productKeyword)}`,
        });
      });
    }
    return items;
  }, [commandOrders, commandProducts, commandUsers, moduleSearchOptions, trimmedCommandQuery]);

  const commandPaletteSections = useMemo(() => {
    const sectionOrder: Array<{ key: CommandPaletteSectionKey; label: string }> = [
      { key: 'modules', label: t('adminLayout.commandPaletteModules') },
      { key: 'orders', label: t('adminLayout.commandPaletteOrders') },
      { key: 'users', label: t('adminLayout.commandPaletteUsers') },
      { key: 'products', label: t('adminLayout.commandPaletteProducts') },
    ];
    return sectionOrder
      .map((section) => ({
        ...section,
        items: commandPaletteItems.filter((item) => item.section === section.key),
      }))
      .filter((section) => section.items.length > 0);
  }, [commandPaletteItems, t]);

  const commandItemIndexById = useMemo(() => {
    const map = new Map<string, number>();
    commandPaletteItems.forEach((item, index) => {
      map.set(item.id, index);
    });
    return map;
  }, [commandPaletteItems]);

  const activeCommandOptionId = useMemo(() => {
    if (!commandPaletteOpen || commandPaletteItems.length === 0) return undefined;
    const activeItem = commandPaletteItems[commandActiveIndex];
    return activeItem ? buildCommandOptionDomId(activeItem.id) : undefined;
  }, [commandActiveIndex, commandPaletteItems, commandPaletteOpen]);

  useEffect(() => {
    setCommandActiveIndex((current) => {
      if (commandPaletteItems.length === 0) return 0;
      return current >= commandPaletteItems.length ? 0 : current;
    });
  }, [commandPaletteItems.length]);

  useEffect(() => {
    if (!commandPaletteOpen || !activeCommandOptionId || typeof document === 'undefined') return;
    const activeElement = document.getElementById(activeCommandOptionId);
    if (activeElement && typeof activeElement.scrollIntoView === 'function') {
      activeElement.scrollIntoView({ block: 'nearest' });
    }
  }, [activeCommandOptionId, commandActiveIndex, commandPaletteOpen]);

  useEffect(() => {
    if (checking || verifyUnavailable || !defaultAdminPath) return;
    const handleCommandPaletteShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen((open) => {
          if (open) {
            commandSearchSeqRef.current += 1;
            commandSearchAbortRef.current?.abort();
            commandSearchAbortRef.current = null;
            setCommandSearching(false);
            return false;
          }
          setCommandQuery('');
          setCommandOrders([]);
          setCommandUsers([]);
          setCommandProducts([]);
          setCommandActiveIndex(0);
          setCommandSearching(false);
          return true;
        });
      }
    };
    window.addEventListener('keydown', handleCommandPaletteShortcut);
    return () => window.removeEventListener('keydown', handleCommandPaletteShortcut);
  }, [checking, defaultAdminPath, verifyUnavailable]);

  useNativeBackHandler(commandPaletteOpen, () => {
    closeCommandPalette();
    return true;
  });

  useEffect(() => {
    if (!commandPaletteOpen || trimmedCommandQuery.length < 2) {
      commandSearchSeqRef.current += 1;
      commandSearchAbortRef.current?.abort();
      commandSearchAbortRef.current = null;
      setCommandSearching(false);
      setCommandOrders([]);
      setCommandUsers([]);
      setCommandProducts([]);
      return;
    }

    const canFetchOrders = canSearchOrders && typeof adminApi?.getOrdersPage === 'function';
    const canFetchUsers = canSearchUsers && typeof adminApi?.getUsersPage === 'function';
    const canFetchProducts = canSearchProducts && typeof adminApi?.getProducts === 'function';
    if (!canFetchOrders && !canFetchUsers && !canFetchProducts) {
      setCommandSearching(false);
      setCommandOrders([]);
      setCommandUsers([]);
      setCommandProducts([]);
      return;
    }

    let disposed = false;
    setCommandSearching(true);
    const timer = window.setTimeout(() => {
      if (disposed) return;
      commandSearchAbortRef.current?.abort();
      const controller = createApiAbortController();
      commandSearchAbortRef.current = controller;
      const requestSeq = commandSearchSeqRef.current + 1;
      commandSearchSeqRef.current = requestSeq;
      const isCurrent = () => (
        !disposed
        && layoutMountedRef.current
        && commandSearchSeqRef.current === requestSeq
        && commandSearchAbortRef.current === controller
        && !controller.signal.aborted
      );

      const tasks: Array<Promise<void>> = [];
      if (canFetchOrders) {
        tasks.push(
          adminApi.getOrdersPage({ search: trimmedCommandQuery, page: 1, size: COMMAND_PALETTE_ENTITY_LIMIT }, { signal: controller.signal })
            .then((res) => {
              if (!isCurrent()) return;
              const items = Array.isArray(res?.data?.items) ? res.data.items : [];
              setCommandOrders(items.slice(0, COMMAND_PALETTE_ENTITY_LIMIT));
            })
            .catch((error) => {
              if (!isCurrent()) return;
              setCommandOrders([]);
              reportNonBlockingError('AdminLayout.commandPaletteOrders', error);
            }),
        );
      } else {
        setCommandOrders([]);
      }

      if (canFetchUsers) {
        tasks.push(
          adminApi.getUsersPage({ keyword: trimmedCommandQuery, page: 1, size: COMMAND_PALETTE_ENTITY_LIMIT }, { signal: controller.signal })
            .then((res) => {
              if (!isCurrent()) return;
              const items = Array.isArray(res?.data?.items) ? res.data.items : [];
              setCommandUsers(items.slice(0, COMMAND_PALETTE_ENTITY_LIMIT));
            })
            .catch((error) => {
              if (!isCurrent()) return;
              setCommandUsers([]);
              reportNonBlockingError('AdminLayout.commandPaletteUsers', error);
            }),
        );
      } else {
        setCommandUsers([]);
      }

      if (canFetchProducts) {
        tasks.push(
          adminApi.getProducts({ keyword: trimmedCommandQuery, page: 0, size: COMMAND_PALETTE_ENTITY_LIMIT }, { signal: controller.signal })
            .then((res) => {
              if (!isCurrent()) return;
              const items = Array.isArray(res?.data?.items) ? res.data.items : [];
              setCommandProducts(items.slice(0, COMMAND_PALETTE_ENTITY_LIMIT));
            })
            .catch((error) => {
              if (!isCurrent()) return;
              setCommandProducts([]);
              reportNonBlockingError('AdminLayout.commandPaletteProducts', error);
            }),
        );
      } else {
        setCommandProducts([]);
      }

      void Promise.allSettled(tasks).finally(() => {
        if (isCurrent()) {
          setCommandSearching(false);
        }
        if (commandSearchAbortRef.current === controller) {
          commandSearchAbortRef.current = null;
        }
      });
    }, COMMAND_PALETTE_DEBOUNCE_MS);

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      commandSearchAbortRef.current?.abort();
      commandSearchAbortRef.current = null;
    };
  }, [canSearchOrders, canSearchProducts, canSearchUsers, commandPaletteOpen, trimmedCommandQuery]);

  const handleCommandInputKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      if (commandPaletteItems.length === 0) return;
      event.preventDefault();
      setCommandActiveIndex((current) => (current + 1) % commandPaletteItems.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      if (commandPaletteItems.length === 0) return;
      event.preventDefault();
      setCommandActiveIndex((current) => (current <= 0 ? commandPaletteItems.length - 1 : current - 1));
      return;
    }
    if (event.key === 'Enter') {
      if (commandPaletteItems.length === 0) return;
      event.preventDefault();
      const targetItem = commandPaletteItems[commandActiveIndex] || commandPaletteItems[0];
      if (targetItem) {
        selectCommandPaletteItem(targetItem);
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      closeCommandPalette();
    }
  }, [closeCommandPalette, commandActiveIndex, commandPaletteItems, selectCommandPaletteItem]);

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
        setChecking(false);
        navigate('/', { replace: true });
        return;
      }
      setLocalStorageItem('role', effectiveRole);
      setCurrentRole(effectiveRole);
      setAdminIdentity((res.data.username || res.data.email || '').trim());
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
      alertSummaryRequestSeqRef.current += 1;
      alertSummaryAbortRef.current?.abort();
      alertSummaryAbortRef.current = null;
      commandSearchSeqRef.current += 1;
      commandSearchAbortRef.current?.abort();
      commandSearchAbortRef.current = null;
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

  const loadAlertSummary = useCallback(async () => {
    if (
      !layoutMountedRef.current
      || checking
      || verifyUnavailable
      || !canSeeAlerts
      || !adminDocumentIsVisible()
      || typeof adminApi?.getAlertSummary !== 'function'
    ) {
      return;
    }
    const requestSeq = alertSummaryRequestSeqRef.current + 1;
    alertSummaryRequestSeqRef.current = requestSeq;
    alertSummaryAbortRef.current?.abort();
    const abortController = createApiAbortController();
    alertSummaryAbortRef.current = abortController;
    const isCurrentRequest = () => layoutMountedRef.current
      && alertSummaryRequestSeqRef.current === requestSeq
      && alertSummaryAbortRef.current === abortController
      && !abortController.signal.aborted;
    try {
      const res = await adminApi.getAlertSummary({ signal: abortController.signal });
      if (!isCurrentRequest()) return;
      const openCount = Number(res?.data?.openCount);
      const openBySeverity = res?.data?.openBySeverity || {};
      const critical = Number(openBySeverity.CRITICAL || 0) + Number(openBySeverity.ERROR || 0);
      setOpenAlertCount(Number.isFinite(openCount) && openCount > 0 ? Math.floor(openCount) : 0);
      setCriticalAlertCount(Number.isFinite(critical) && critical > 0 ? Math.floor(critical) : 0);
    } catch (error) {
      if (isCurrentRequest()) {
        setOpenAlertCount(0);
        setCriticalAlertCount(0);
        reportNonBlockingError('AdminLayout.loadAlertSummary', error);
      }
    } finally {
      if (alertSummaryAbortRef.current === abortController) alertSummaryAbortRef.current = null;
    }
  }, [canSeeAlerts, checking, verifyUnavailable]);

  const alertPollingActive = process.env.NODE_ENV !== 'test'
    && !checking
    && !verifyUnavailable
    && canSeeAlerts;

  useEffect(() => {
    if (checking || verifyUnavailable || !canSeeAlerts) {
      alertSummaryRequestSeqRef.current += 1;
      alertSummaryAbortRef.current?.abort();
      alertSummaryAbortRef.current = null;
      setOpenAlertCount(0);
      setCriticalAlertCount(0);
      return;
    }
    // In non-test builds, useVisiblePolling owns the immediate fetch and visibility-change refresh.
    if (alertPollingActive) return;
    void loadAlertSummary();
  }, [alertPollingActive, canSeeAlerts, checking, loadAlertSummary, verifyUnavailable]);

  useVisiblePolling({
    enabled: alertPollingActive,
    intervalMs: 30000,
    run: loadAlertSummary,
  });

  const reloadPermissions = useCallback(() => checkAdmin(false), [checkAdmin]);

  const adminPermissionsContext = useMemo<AdminPermissionsContextValue>(() => ({
    role: currentRole,
    permissions,
    loaded: !checking && !verifyUnavailable,
    error: verifyUnavailable ? t('adminLayout.verifyUnavailable') : null,
    reloadPermissions,
  }), [checking, currentRole, permissions, reloadPermissions, t, verifyUnavailable]);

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
          <div className="admin-layout__drawerSearch">
            <ShopSelect
              showSearch
              value={undefined}
              options={moduleSearchOptions}
              onChange={handleQuickModuleJump}
              placeholder={t('adminLayout.moduleSearchPlaceholder', { defaultValue: 'Jump to module...' })}
              searchPlaceholder={t('adminLayout.moduleSearchPlaceholder', { defaultValue: 'Jump to module...' })}
              emptyContent={t('adminLayout.moduleSearchEmpty', { defaultValue: 'No matching modules' })}
              ariaLabel={t('adminLayout.moduleSearchLabel', { defaultValue: 'Quick module search' })}
              className="admin-layout__moduleJump"
              popupClassName="shop-mobile-popup-layer admin-layout__moduleJumpPopup"
            />
          </div>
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
            <div className="admin-layout__headerLead">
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
              <nav className="admin-layout__breadcrumb" aria-label={t('adminLayout.title')}>
                <span className="admin-layout__breadcrumbRoot">{t('adminLayout.title')}</span>
                {activeGroupLabel && activeGroupLabel !== activeAdminHeading ? (
                  <>
                    <span className="admin-layout__breadcrumbSep" aria-hidden="true">/</span>
                    <span className="admin-layout__breadcrumbGroup">{activeGroupLabel}</span>
                  </>
                ) : null}
                <span className="admin-layout__breadcrumbSep" aria-hidden="true">/</span>
                <h1 className="admin-layout__pageTitle">{activeAdminHeading}</h1>
              </nav>
            </div>
            <ShopSpace className="admin-layout__headerActions" size={8} wrap>
              <ShopButton
                type="default"
                size="small"
                icon={<SearchOutlined />}
                onClick={openCommandPalette}
                className="admin-layout__commandTrigger"
                data-testid="admin-command-palette-trigger"
                aria-label={t('adminLayout.commandPaletteTitle')}
                aria-keyshortcuts="Control+K Meta+K"
              >
                <span className="admin-layout__commandTriggerLabel">{t('adminLayout.commandPaletteTitle')}</span>
                <kbd className="admin-layout__commandShortcut">{t('adminLayout.commandPaletteShortcut')}</kbd>
              </ShopButton>
              <div className="admin-layout__moduleJumpWrap">
                <SearchOutlined className="admin-layout__moduleJumpIcon" aria-hidden="true" />
                <ShopSelect
                  size="small"
                  showSearch
                  value={undefined}
                  options={moduleSearchOptions}
                  onChange={handleQuickModuleJump}
                  placeholder={t('adminLayout.moduleSearchPlaceholder', { defaultValue: 'Jump to module...' })}
                  searchPlaceholder={t('adminLayout.moduleSearchPlaceholder', { defaultValue: 'Jump to module...' })}
                  emptyContent={t('adminLayout.moduleSearchEmpty', { defaultValue: 'No matching modules' })}
                  ariaLabel={t('adminLayout.moduleSearchLabel', { defaultValue: 'Quick module search' })}
                  className="admin-layout__moduleJump"
                  popupClassName="shop-mobile-popup-layer admin-layout__moduleJumpPopup"
                />
              </div>
              <div className="admin-layout__langWrap">
                <GlobalOutlined className="admin-layout__langIcon" aria-hidden="true" />
                <ShopSelect
                  size="small"
                  value={language}
                  options={languageOptions}
                  onChange={handleLanguageChange}
                  ariaLabel={t('adminLayout.languageLabel', { defaultValue: t('nav.language') })}
                  className="admin-layout__langSelect"
                  popupClassName="shop-mobile-popup-layer admin-layout__langPopup"
                />
              </div>
              {(adminIdentity || currentRole) ? (
                <div className="admin-layout__identity" data-testid="admin-header-identity">
                  <UserOutlined className="admin-layout__identityIcon" aria-hidden="true" />
                  {adminIdentity ? <span className="admin-layout__identityName">{adminIdentity}</span> : null}
                  {currentRole ? (
                    <ShopTag color={roleColor(currentRole)} className="admin-layout__roleTag">
                      {t(roleLabelKey(currentRole))}
                    </ShopTag>
                  ) : null}
                </div>
              ) : null}
              {canSeeAlerts && openAlertCount > 0 ? (
                <Link
                  to="/admin/alerts"
                  className={criticalAlertCount > 0 ? 'admin-layout__alertsPill admin-layout__alertsPill--critical' : 'admin-layout__alertsPill'}
                  data-testid="admin-header-alerts-badge"
                  aria-label={t('adminLayout.openAlertsAria', { count: openAlertCount })}
                  title={t('adminLayout.openAlertsAria', { count: openAlertCount })}
                >
                  <AlertOutlined aria-hidden="true" />
                  <span>{t('adminLayout.openAlertsBadge', { count: openAlertCount })}</span>
                </Link>
              ) : null}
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
          <ErrorBoundary key={location.pathname} homePath="/admin/dashboard" homeLabel={t('adminLayout.dashboard')}>
            <Outlet context={adminPermissionsContext} />
          </ErrorBoundary>
        </Content>
      </Layout>
      <ShopModal
        open={commandPaletteOpen}
        onClose={closeCommandPalette}
        title={t('adminLayout.commandPaletteTitle')}
        footer={null}
        width={600}
        rootClassName="admin-layout__commandModal"
        ariaLabel={t('adminLayout.commandPaletteTitle')}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="admin-layout__commandPalette" data-testid="admin-command-palette">
          <div className="admin-layout__commandInputWrap">
            <SearchOutlined className="admin-layout__commandInputIcon" aria-hidden="true" />
            <input
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-expanded={commandPaletteOpen}
              aria-controls={COMMAND_PALETTE_LISTBOX_ID}
              aria-activedescendant={activeCommandOptionId}
              value={commandQuery}
              onChange={(event) => {
                setCommandQuery(event.target.value);
                setCommandActiveIndex(0);
              }}
              onKeyDown={handleCommandInputKeyDown}
              placeholder={t('adminLayout.commandPalettePlaceholder')}
              aria-label={t('adminLayout.commandPalettePlaceholder')}
              className="admin-layout__commandInput"
              data-shop-modal-initial-focus="true"
              data-testid="admin-command-palette-input"
              autoComplete="off"
            />
          </div>
          {commandSearching ? (
            <div className="admin-layout__commandStatus" role="status" aria-live="polite">
              {t('adminLayout.commandPaletteSearching')}
            </div>
          ) : null}
          <div id={COMMAND_PALETTE_LISTBOX_ID} className="admin-layout__commandResults" role="listbox" aria-label={t('adminLayout.commandPaletteTitle')}>
            {commandPaletteSections.length > 0 ? commandPaletteSections.map((section) => {
              const groupLabelId = `${COMMAND_PALETTE_LISTBOX_ID}-group-${section.key}`;
              return (
                <div
                  key={section.key}
                  role="group"
                  aria-labelledby={groupLabelId}
                  className="admin-layout__commandGroup"
                >
                  <div id={groupLabelId} className="admin-layout__commandGroupLabel">{section.label}</div>
                  {section.items.map((item) => {
                    const index = commandItemIndexById.get(item.id) ?? -1;
                    const isActive = index === commandActiveIndex;
                    const optionDomId = buildCommandOptionDomId(item.id);
                    return (
                      <button
                        key={item.id}
                        id={optionDomId}
                        type="button"
                        role="option"
                        tabIndex={-1}
                        aria-selected={isActive}
                        className={`admin-layout__commandOption${isActive ? ' admin-layout__commandOption--active' : ''}`}
                        onMouseEnter={() => {
                          if (index >= 0) setCommandActiveIndex(index);
                        }}
                        onClick={() => selectCommandPaletteItem(item)}
                      >
                        <span className="admin-layout__commandOptionTitle">{item.title}</span>
                        {item.subtitle ? (
                          <span className="admin-layout__commandOptionSub">{item.subtitle}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              );
            }) : !commandSearching ? (
              <div className="admin-layout__commandEmpty">{t('adminLayout.commandPaletteEmpty')}</div>
            ) : null}
          </div>
        </div>
      </ShopModal>
    </Layout>
  );
};

export default AdminLayout;
