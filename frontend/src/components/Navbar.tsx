import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { announceAccessibleMessage } from '../utils/accessibleMessage';
import { ShopIcon, SI } from './ShopIcon';
import ShopSearchField from './ShopSearchField';
import ShopBadge from './ShopBadge';
import ShopDropdown, { type ShopDropdownItem } from './ShopDropdown';
import ShopSelect from './ShopSelect';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { announcementApi, cartApi, couponApi, createApiAbortController, loyaltyApi, notificationApi, productApi, userApi, wishlistApi } from '../api';
import { searchApi } from '../api';
import { useAuth } from '../hooks/useAuth';
import { usePetProfiles } from '../hooks/usePetProfiles';
import { LANGUAGE_LABELS, type Language, SUPPORTED_LANGUAGES, useLanguage } from '../i18n';
import type { CartItem, SiteAnnouncementPublic } from '../types';
import type { SearchSuggestCategory, SearchSuggestProduct, SearchSuggestResponse, SearchTrendingCategory, SearchTrendingResponse } from '../types';
import { CurrencyCode, markets } from '../utils/market';
import { dispatchDomEvent } from '../utils/domEvents';
import { useMarket } from '../hooks/useMarket';
import { getGuestCartItems } from '../utils/guestCart';
import { readCompareProductIds } from '../utils/productCompare';
import {
  ADMIN_NAV_PAGE_PERMISSIONS,
  BUGS_ACCESS_PERMISSIONS,
  BUGS_PAGE_PERMISSION,
  getEffectiveRole,
  isAdminRole,
} from '../utils/roles';
import {
  getActiveStockAlertCount,
  loadActiveStockAlertIds,
  STOCK_ALERTS_UPDATED_EVENT,
  type StockAlertsUpdatedEventDetail,
} from '../utils/stockAlerts';
import { loadGuestSupportContext } from '../utils/guestSupportContext';
import { getLocalStorageItem, removeLocalStorageItem, setLocalStorageItem } from '../utils/safeStorage';
import { cancelIdleTask, scheduleIdleTask, type ScheduledIdleTask } from '../utils/idleScheduler';
import { normalizeAnnouncementLink } from '../utils/announcementLinks';
import { buildLoginUrlFromWindow } from '../utils/authRedirect';
import { AUTH_SESSION_CHANGED_EVENT, AUTH_SESSION_STORAGE_KEYS } from '../utils/authEvents';
import {
  currentMobileVersionCode,
  fetchLatestMobileRelease,
  isNativeAndroidApp,
  isNativeMobileApp,
  openMobileReleaseDownload,
  resolveMobileReleaseDownloadUrl,
  type MobileReleaseManifest,
} from '../utils/mobileUpdate';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { isCommercialAnnouncement } from '../utils/commercialAnnouncement';
import {
  readSearchHistory,
  recordSearchHistoryTerm,
  SEARCH_HISTORY_KEY,
  SEARCH_HISTORY_UPDATED_EVENT,
  writeSearchHistory,
} from '../utils/searchHistory';
import { productImageFallback, resolveProductImage } from '../utils/productMedia';
import { hasActiveFocusTrap } from '../utils/focusTrap';
import './Navbar.css';

export const LOYALTY_UPDATED_EVENT = 'shop:loyalty-updated';
export type LoyaltyUpdatedEventDetail = {
  pointsBalance?: number;
};

const NAV_SEARCH_MAX_LENGTH = 80;
const NAV_SEARCH_SUGGEST_DEBOUNCE_MS = 250;
const NAV_SEARCH_SUGGEST_LIMIT = 8;
const POPULAR_SUGGESTIONS = [
  { key: 'nav.suggestions.dogToys', query: 'toys' },
  { key: 'nav.suggestions.catLitter', query: 'litter' },
  { key: 'nav.suggestions.petBeds', query: 'bed' },
  { key: 'nav.suggestions.leashes', query: 'leash' },
] as const;

const POPULAR_SUGGESTION_QUERY_BY_KEY: Record<string, string> = {
  'nav.suggestions.dogFood': 'food',
  'nav.suggestions.catTreats': 'treats',
  'nav.suggestions.dogToys': 'toys',
  'nav.suggestions.catLitter': 'litter',
  'nav.suggestions.petBeds': 'bed',
  'nav.suggestions.leashes': 'leash',
};

type NavSuggestOption =
  | { id: string; kind: 'recent'; value: string }
  | { id: string; kind: 'popular'; value: string; query: string }
  | { id: string; kind: 'keyword'; value: string }
  | { id: string; kind: 'category'; category: SearchSuggestCategory | SearchTrendingCategory }
  | { id: string; kind: 'product'; product: SearchSuggestProduct }
  | { id: string; kind: 'view-all'; value: string };

const renderHighlightedMatch = (text: string, query: string): React.ReactNode => {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const matchIndex = lowerText.indexOf(lowerQuery);
  if (matchIndex < 0) return text;
  const before = text.slice(0, matchIndex);
  const matched = text.slice(matchIndex, matchIndex + trimmed.length);
  const after = text.slice(matchIndex + trimmed.length);
  return (
    <>
      {before}
      <mark className="shop-nav__suggestHighlight">{matched}</mark>
      {after}
    </>
  );
};
const NAV_BADGE_REFRESH_DEBOUNCE_MS = 350;
const NAV_POPUP_Z_INDEX = 2400;
const languageOptions = SUPPORTED_LANGUAGES.map((value) => ({ value, label: LANGUAGE_LABELS[value] }));
const NAV_BADGE_REPORT_CONTEXTS = {
  'stock alert': 'Navbar.refreshStockAlertBadge',
  cart: 'Navbar.refreshCartBadge',
  notification: 'Navbar.refreshNotificationBadge',
  wishlist: 'Navbar.refreshWishlistBadge',
  coupon: 'Navbar.refreshCouponBadge',
} as const;
type NavBadgeSource = keyof typeof NAV_BADGE_REPORT_CONTEXTS;

const normalizeNavKeyword = (value: string) => value.trim().slice(0, NAV_SEARCH_MAX_LENGTH);
const readNavAuthSnapshot = () => ({
  token: getLocalStorageItem('token') || '',
  username: getLocalStorageItem('username') || '',
  role: getLocalStorageItem('role') || '',
  adminDefaultPath: getLocalStorageItem('adminDefaultPath') || '/admin',
});
const normalizeBadgeCount = (value: unknown) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : 0;
};

const Navbar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const isPathActive = useCallback(
    (paths: string[]) => paths.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`)),
    [location.pathname],
  );
  const isProductsActive = location.pathname === '/products' || location.pathname.startsWith('/products/');
  const isCartActive = isPathActive(['/cart']);
  const isCouponsActive = isPathActive(['/coupons']);
  const isSeckillActive = isPathActive(['/seckill']);
  const isPaymentInstructionsRoute = location.pathname.startsWith('/payment/');
  const isAccountActive = isPathActive(['/profile', '/login', '/register']);
  const navSearchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const urlSearchKeyword = location.pathname === '/products'
    ? normalizeNavKeyword(navSearchParams.get('keyword') || '')
    : '';
  const activeProductKeyword = (navSearchParams.get('keyword') || '').toLowerCase();
  const [searchQuery, setSearchQuery] = useState(urlSearchKeyword);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => readSearchHistory());
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestError, setSuggestError] = useState(false);
  const [suggestData, setSuggestData] = useState<SearchSuggestResponse | null>(null);
  const [trendingData, setTrendingData] = useState<SearchTrendingResponse | null>(null);
  const trendingLoadedRef = useRef(false);
  const [activeSuggestIndex, setActiveSuggestIndex] = useState(-1);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const suggestListboxId = useId();
  const suggestSeqRef = useRef(0);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const isDealsActive = isProductsActive && navSearchParams.get('discount') === 'true';
  const isSmartDevicesActive = isProductsActive && navSearchParams.get('collection') === 'smart-devices';

  useEffect(() => {
    setSearchQuery(urlSearchKeyword);
  }, [urlSearchKeyword]);

  useEffect(() => {
    const syncHistory = (event?: Event) => {
      if (event instanceof StorageEvent && event.key && event.key !== SEARCH_HISTORY_KEY) return;
      setRecentSearches(readSearchHistory());
    };
    window.addEventListener(SEARCH_HISTORY_UPDATED_EVENT, syncHistory);
    window.addEventListener('storage', syncHistory);
    return () => {
      window.removeEventListener(SEARCH_HISTORY_UPDATED_EVENT, syncHistory);
      window.removeEventListener('storage', syncHistory);
    };
  }, []);
  const isProductKeywordActive = useCallback(
    (...terms: string[]) => isProductsActive && terms.some((term) => Boolean(term) && activeProductKeyword.includes(term)),
    [activeProductKeyword, isProductsActive],
  );
  const [authSnapshot, setAuthSnapshot] = useState(readNavAuthSnapshot);
  const { user: authUser, token, logout: logoutAuthSession } = useAuth();
  const { pets: petProfiles, activePet, setActivePetId } = usePetProfiles();
  const username = authUser?.username || authSnapshot.username;
  const [navRole, setNavRole] = useState(authSnapshot.role);
  const [adminPath, setAdminPath] = useState(authSnapshot.adminDefaultPath);
  const canAccessAdmin = isAdminRole(navRole);
  const [cartCount, setCartCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [couponCount, setCouponCount] = useState(0);
  const [compareCount, setCompareCount] = useState(0);
  const [alertCount, setAlertCount] = useState(0);
  const [loyaltyPoints, setLoyaltyPoints] = useState<number | null>(null);
  const [announcements, setAnnouncements] = useState<SiteAnnouncementPublic[]>([]);
  const [announcementPaused, setAnnouncementPaused] = useState(false);
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [mobileRelease, setMobileRelease] = useState<MobileReleaseManifest | null>(null);
  const [openingAndroidApk, setOpeningAndroidApk] = useState(false);
  const [nativeBottomNav, setNativeBottomNav] = useState(() => isNativeMobileApp());
  const [openDropdowns, setOpenDropdowns] = useState<Record<string, boolean>>({});
  const { language, setLanguage, t } = useLanguage();
  const { currency, setCurrency, market, formatMoney, returnWindowDays } = useMarket();
  const navSearchActionLabel = `${t('common.search')}: ${t('nav.searchPlaceholder')}`;
  const badgeLoadWarningShown = useRef(false);
  const translateRef = useRef(t);
  translateRef.current = t;
  const showBadgeLoadWarning = useCallback((source: NavBadgeSource, error: unknown) => {
    reportNonBlockingError(NAV_BADGE_REPORT_CONTEXTS[source], error);
    if (isNativeMobileApp() || document.body?.classList.contains('shop-mobile-app')) {
      return;
    }
    if (!badgeLoadWarningShown.current) {
      badgeLoadWarningShown.current = true;
      announceAccessibleMessage(translateRef.current('nav.badgeLoadFailed'), 'warning');
    }
  }, []);
  const syncAuthSnapshot = useCallback(() => {
    const nextSnapshot = readNavAuthSnapshot();
    setAuthSnapshot(nextSnapshot);
    setNavRole(nextSnapshot.role);
    setAdminPath(nextSnapshot.adminDefaultPath);
  }, []);

  useEffect(() => {
    const effectiveRole = authUser ? getEffectiveRole(authUser.role, authUser.roleCode) : '';
    if (effectiveRole) {
      setNavRole(effectiveRole);
    } else if (!token) {
      setNavRole('');
      setAdminPath('/admin');
    }
  }, [authUser, token]);

  useEffect(() => {
    const handleAuthStorageChange = (event: StorageEvent) => {
      if (!event.key || AUTH_SESSION_STORAGE_KEYS.includes(event.key)) {
        syncAuthSnapshot();
      }
    };
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, syncAuthSnapshot);
    window.addEventListener('storage', handleAuthStorageChange);
    return () => {
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, syncAuthSnapshot);
      window.removeEventListener('storage', handleAuthStorageChange);
    };
  }, [syncAuthSnapshot]);

  useEffect(() => {
    if (isPaymentInstructionsRoute) {
      setAnnouncements([]);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    announcementApi.getActive(4, { signal: abortController.signal })
      .then((response) => {
        if (!disposed && !abortController.signal.aborted) {
          setAnnouncements((response.data || []).filter(isCommercialAnnouncement));
        }
      })
      .catch((error) => {
        if (!disposed && !abortController.signal.aborted) {
          reportNonBlockingError('Navbar.fetchAnnouncements', error);
          setAnnouncements([]);
        }
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [isPaymentInstructionsRoute]);

  useEffect(() => {
    if (isPaymentInstructionsRoute) {
      setMobileRelease(null);
      return;
    }
    if (isNativeMobileApp() && !isNativeAndroidApp()) {
      setMobileRelease(null);
      return;
    }

    let disposed = false;
    fetchLatestMobileRelease().then((release) => {
      if (!disposed) {
        setMobileRelease(release);
      }
    });
    return () => {
      disposed = true;
    };
  }, [isPaymentInstructionsRoute]);

  useEffect(() => {
    const refreshNativeBottomNav = () => {
      setNativeBottomNav(isNativeMobileApp() || Boolean(document.body?.classList.contains('shop-mobile-app')));
    };
    refreshNativeBottomNav();
    const refreshTimer = window.setTimeout(refreshNativeBottomNav, 0);
    return () => window.clearTimeout(refreshTimer);
  }, []);

  const mobileTaskBottomBarHidden = location.pathname.startsWith('/products/')
    || ['/cart', '/checkout', '/track-order', '/login', '/register', '/forgot-password'].includes(location.pathname);
  const bottomBarClassName = [
    'shop-nav__bottomBar',
    `shop-nav__bottomBar--${language}`,
    nativeBottomNav ? 'shop-nav__bottomBar--native' : '',
    mobileTaskBottomBarHidden ? 'shop-nav__bottomBar--mobile-task-hidden' : '',
  ].filter(Boolean).join(' ');
  const currencyOptions = Object.values(markets).map((item) => ({ value: item.currency, label: item.label }));
  const safeCartCount = normalizeBadgeCount(cartCount);
  const safeUnreadCount = normalizeBadgeCount(unreadCount);
  const safeWishlistCount = normalizeBadgeCount(wishlistCount);
  const safeCouponCount = normalizeBadgeCount(couponCount);
  const safeCompareCount = normalizeBadgeCount(compareCount);
  const safeAlertCount = normalizeBadgeCount(alertCount);
  const communitySignalCount = safeWishlistCount + safeUnreadCount + safeCouponCount + safeCompareCount + safeAlertCount;
  const utilityMenuCount = token ? communitySignalCount : safeCompareCount + safeAlertCount;
  const wishlistBadgeLabel = `${t('nav.ariaFavorites')}: ${safeWishlistCount}`;
  const notificationsBadgeLabel = `${t('nav.ariaNotifications')}: ${safeUnreadCount}`;
  const utilityMenuBadgeLabel = `${t('nav.more')}: ${utilityMenuCount}`;
  const cartBadgeLabel = `${t('nav.ariaCart')}: ${safeCartCount}`;
  const renderCartBadge = () => (
    <ShopBadge count={safeCartCount} size="small" overflowCount={99}>
      <ShopIcon path={SI.cart} />
    </ShopBadge>
  );
  const androidApkUrl = useMemo(
    () => (mobileRelease ? resolveMobileReleaseDownloadUrl(mobileRelease) : ''),
    [mobileRelease],
  );
  const nativeAndroidReleaseAvailable = Boolean(
    nativeBottomNav
    && isNativeAndroidApp()
    && mobileRelease
    && androidApkUrl
    && (mobileRelease.versionCode || 0) > currentMobileVersionCode(),
  );
  const browserAndroidReleaseAvailable = !nativeBottomNav;
  const showAndroidDownloadLink = nativeAndroidReleaseAvailable || browserAndroidReleaseAvailable;
  const androidDownloadActionLabel = androidApkUrl ? t('nav.downloadAndroid') : t('nav.mobileAppUnavailable');
  const bottomAccountLabel = t('nav.accountShort', { defaultValue: t('nav.account') });
  const renderNavAmountText = (label: string, amount: string) => {
    const parts = label.split(amount);
    if (parts.length <= 1) return label;
    return (
      <span className="shop-nav__amountPhrase commerce-atomic">
        {parts.map((part, index) => (
          <React.Fragment key={`${part}-${index}`}>
            {part}
            {index < parts.length - 1 ? <span className="commerce-money">{amount}</span> : null}
          </React.Fragment>
        ))}
      </span>
    );
  };
  const freeShippingThresholdText = market.freeShippingThreshold > 0
    ? renderNavAmountText(
      t('nav.freeShippingOver', { amount: formatMoney(market.freeShippingThreshold) }),
      formatMoney(market.freeShippingThreshold),
    )
    : t(market.freeShippingThreshold < 0 ? 'pages.cart.shippingCalculatedAtCheckout' : 'pages.cart.freeShippingUnlocked');
  const trustFreeShippingText = market.freeShippingThreshold > 0
    ? renderNavAmountText(
      t('home.trust.freeShipping', { amount: formatMoney(market.freeShippingThreshold) }),
      formatMoney(market.freeShippingThreshold),
    )
    : t(market.freeShippingThreshold < 0 ? 'pages.cart.shippingCalculatedAtCheckout' : 'pages.cart.freeShippingUnlocked');
  const activePetDropdownItems = useMemo<ShopDropdownItem[]>(() => {
    if (!petProfiles.length) return [];
    return [
      ...petProfiles.map((pet) => {
        const isCurrent = activePet?.id === pet.id;
        return {
          key: `pet-profile-${pet.id}`,
          className: isCurrent ? 'shop-nav__petMenuItem shop-nav__petMenuItem--active' : 'shop-nav__petMenuItem',
          label: (
            <span className="shop-nav__dropdownPet">
              <span className="shop-nav__dropdownPetName">{pet.name}</span>
              {isCurrent ? <span className="shop-nav__dropdownPetCheck" aria-hidden="true">✓</span> : null}
            </span>
          ),
          onClick: () => setActivePetId(pet.id),
        };
      }),
      { key: 'pet-profiles-divider', type: 'divider' as const },
      {
        key: 'manage-pets',
        icon: <ShopIcon path={SI.settings} />,
        label: t('nav.managePets'),
        onClick: () => navigate('/profile?tab=pets'),
      },
    ];
  }, [activePet?.id, navigate, petProfiles, setActivePetId, t]);

  const navHighlights = [
    freeShippingThresholdText,
    t('nav.followDeals'),
    t('nav.help'),
  ];
  const renderCurrentMenuLabel = (active: boolean, label: React.ReactNode) => (
    <span className={active ? 'shop-nav__menu-current' : 'shop-nav__menu-item'}>
      {active ? <ShopIcon path={SI.check} /> : <span className="shop-nav__menu-check-spacer" />}
      {label}
    </span>
  );
  const buildLocaleMenuItems = () => [
    { key: 'language-title', label: t('nav.language'), disabled: true },
    ...languageOptions.map((item) => ({
      key: `lang-${item.value}`,
      label: renderCurrentMenuLabel(language === item.value, item.label),
      onClick: () => setLanguage(item.value as Language),
    })),
    { key: 'locale-divider', type: 'divider' as const },
    { key: 'currency-title', label: t('nav.currency'), disabled: true },
    ...currencyOptions.map((item) => ({
      key: `currency-${item.value}`,
      label: renderCurrentMenuLabel(currency === item.value, item.label),
      onClick: () => setCurrency(item.value as CurrencyCode),
    })),
  ];
  const setDropdownOpen = useCallback((key: string, open: boolean) => {
    setOpenDropdowns((current) => (open ? { [key]: true } : { ...current, [key]: false }));
  }, []);
  const isDropdownOpen = useCallback((key: string) => Boolean(openDropdowns[key]), [openDropdowns]);

  useEffect(() => {
    setOpenDropdowns({});
  }, [location.hash, location.pathname, location.search]);

  const openSupport = () => {
    if (!token) {
      const guestContext = loadGuestSupportContext();
      if (guestContext) {
        dispatchDomEvent('shop:open-support', guestContext);
        return;
      }
      dispatchDomEvent('shop:open-support');
      return;
    }
    dispatchDomEvent('shop:open-support');
  };

  const openNativeAndroidDownload = async () => {
    if (!mobileRelease || openingAndroidApk || (nativeBottomNav && !isNativeAndroidApp())) return;
    setOpeningAndroidApk(true);
    try {
      const opened = await openMobileReleaseDownload(mobileRelease);
      if (!opened) {
        announceAccessibleMessage(t('appUpdate.downloadFailed'), 'error');
      }
    } catch (error) {
      reportNonBlockingError('Navbar.openNativeAndroidDownload', error);
      announceAccessibleMessage(t('appUpdate.downloadFailed'), 'error');
    } finally {
      setOpeningAndroidApk(false);
    }
  };

  const handleAndroidDownloadUnavailable = () => {
    announceAccessibleMessage(t('nav.mobileAppUnavailable'), 'warning');
  };

  const androidDownloadMenuItem = showAndroidDownloadLink
    ? nativeBottomNav
      ? {
        key: 'android-app',
        icon: <ShopIcon path={SI.download} />,
        label: t('nav.downloadAndroid'),
        disabled: openingAndroidApk,
        onClick: () => {
          void openNativeAndroidDownload();
        },
      }
      : {
        key: 'android-app',
        icon: <ShopIcon path={SI.download} />,
        label: t('nav.downloadAndroid'),
        onClick: () => {
          if (!androidApkUrl) {
            handleAndroidDownloadUnavailable();
            return;
          }
          const anchor = document.createElement('a');
          anchor.href = androidApkUrl;
          anchor.download = '';
          anchor.rel = 'noopener';
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
        },
      }
    : null;

  useEffect(() => {
    if (!token) {
      setNavRole('');
      setAdminPath('/admin');
      return;
    }
    if (isPaymentInstructionsRoute) {
      return;
    }
    let disposed = false;
    let activeAbortController: AbortController | null = null;
    const refreshAdminAccess = () => {
      activeAbortController?.abort();
      const abortController = createApiAbortController();
      activeAbortController = abortController;
      const isCurrentRefresh = () => (
        !disposed
        && activeAbortController === abortController
        && !abortController.signal.aborted
      );
      userApi.getProfile({ signal: abortController.signal })
        .then((profileRes) => {
          if (!isCurrentRefresh()) return;
          const effectiveRole = getEffectiveRole(profileRes.data.role, profileRes.data.roleCode);
          setLocalStorageItem('role', effectiveRole);
          setNavRole(effectiveRole);
          if (!isAdminRole(effectiveRole)) {
            removeLocalStorageItem('adminDefaultPath');
            setAdminPath('/admin');
            return null;
          }
          return import(/* webpackChunkName: "api-admin" */ '../api/admin').then(({ adminApi }) => adminApi.getMyPermissions({ signal: abortController.signal }));
        })
        .then((permissionsRes) => {
          if (!isCurrentRefresh() || !permissionsRes) return;
          const permissions = permissionsRes.data.permissions || [];
          const effectiveRole = getEffectiveRole(permissionsRes.data.role, permissionsRes.data.roleCode);
          setLocalStorageItem('role', effectiveRole);
          setNavRole(effectiveRole);
          const defaultPage = ADMIN_NAV_PAGE_PERMISSIONS.find((permission) => permissions.includes(permission))
            || (BUGS_ACCESS_PERMISSIONS.some((permission) => permissions.includes(permission)) ? BUGS_PAGE_PERMISSION : undefined);
          const nextDefault = defaultPage ? `/admin/${defaultPage}` : '/admin';
          setLocalStorageItem('adminDefaultPath', nextDefault);
          setAdminPath(nextDefault);
        })
        .catch((error) => {
          if (!isCurrentRefresh()) return;
          reportNonBlockingError('Navbar.refreshAdminAccess', error);
          const localRole = getLocalStorageItem('role') || '';
          setNavRole(localRole);
          setAdminPath(getLocalStorageItem('adminDefaultPath') || '/admin');
        })
        .finally(() => {
          if (activeAbortController === abortController) activeAbortController = null;
        });
    };
    refreshAdminAccess();
    window.addEventListener('shop:admin-permissions-updated', refreshAdminAccess);
    return () => {
      disposed = true;
      activeAbortController?.abort();
      activeAbortController = null;
      window.removeEventListener('shop:admin-permissions-updated', refreshAdminAccess);
    };
  }, [isPaymentInstructionsRoute, token]);

  useEffect(() => {
    const refreshCompareCount = () => setCompareCount(readCompareProductIds().length);
    let disposed = false;
    const idleTasks: ScheduledIdleTask[] = [];
    const refreshTimers: Record<string, number | undefined> = {};
    const badgeAbortControllers: Record<string, AbortController | undefined> = {};
    // Debouncing only merges refreshes that are still pending. A refresh already
    // awaiting the network can be overtaken by a newer one for the same badge, and
    // the slower response would otherwise win and show a stale count. Each run
    // claims a monotonic sequence number per badge so only the latest run applies.
    const refreshSeq: Record<string, number> = {};
    const claimBadgeRefresh = (key: string) => {
      badgeAbortControllers[key]?.abort();
      const abortController = createApiAbortController();
      badgeAbortControllers[key] = abortController;
      const requestSeq = (refreshSeq[key] ?? 0) + 1;
      refreshSeq[key] = requestSeq;
      return {
        signal: abortController.signal,
        isCurrentRefresh: () => (
          !disposed
          && refreshSeq[key] === requestSeq
          && badgeAbortControllers[key] === abortController
          && !abortController.signal.aborted
        ),
      };
    };
    const queueIdleRefresh = (callback: () => void | Promise<void>, timeout?: number) => {
      idleTasks.push(scheduleIdleTask(() => {
        if (!disposed) void callback();
      }, timeout));
    };
    const cancelMergedRefresh = (key: string) => {
      const existingTimer = refreshTimers[key];
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        delete refreshTimers[key];
      }
    };
    const queueMergedRefresh = (key: string, callback: () => void | Promise<void>) => {
      cancelMergedRefresh(key);
      refreshTimers[key] = window.setTimeout(() => {
        delete refreshTimers[key];
        if (!disposed) void callback();
      }, NAV_BADGE_REFRESH_DEBOUNCE_MS);
    };
    let loadingAlertIds = false;
    const refreshAlertCount = async () => {
      const { isCurrentRefresh, signal } = claimBadgeRefresh('alerts');
      if (!token) {
        setAlertCount(0);
        return;
      }
      let productIds: number[];
      loadingAlertIds = true;
      try {
        const activeIds = await loadActiveStockAlertIds({ signal });
        if (!isCurrentRefresh()) return;
        productIds = Array.from(activeIds);
      } catch (error) {
        if (!signal.aborted && isCurrentRefresh()) {
          setAlertCount(getActiveStockAlertCount());
          showBadgeLoadWarning('stock alert', error);
        }
        return;
      } finally {
        loadingAlertIds = false;
      }
      if (productIds.length === 0) {
        setAlertCount(0);
        return;
      }
      try {
        const response = await productApi.getByIds(productIds, { signal });
        if (!isCurrentRefresh()) return;
        let readyCount = 0;
        for (const product of response.data) {
          if (product.stock === undefined || product.stock > 0) readyCount += 1;
        }
        setAlertCount(readyCount);
      } catch (error) {
        if (!signal.aborted && isCurrentRefresh()) {
          setAlertCount(0);
          showBadgeLoadWarning('stock alert', error);
        }
      }
    };
    const refreshGuestCartCount = () => {
      const count = getGuestCartItems().reduce((sum, item) => sum + normalizeBadgeCount(item.quantity), 0);
      setCartCount(count);
    };
    const refreshCartCount = async () => {
      const { isCurrentRefresh, signal } = claimBadgeRefresh('cart');
      if (token) {
        try {
          const res = await cartApi.getItems(0, { signal });
          if (!isCurrentRefresh()) return;
          const count = res.data.reduce((sum: number, item: CartItem) => sum + normalizeBadgeCount(item.quantity), 0);
          setCartCount(count);
        } catch (error) {
          if (!signal.aborted && isCurrentRefresh()) {
            setCartCount(0);
            showBadgeLoadWarning('cart', error);
          }
        }
      } else {
        refreshGuestCartCount();
      }
    };
    const refreshUnreadCount = async () => {
      const { isCurrentRefresh, signal } = claimBadgeRefresh('unread');
      if (!token) {
        setUnreadCount(0);
        return;
      }
      try {
        const res = await notificationApi.getUnreadCount(0, false, { signal });
        if (isCurrentRefresh()) setUnreadCount(normalizeBadgeCount(res.data.count));
        } catch (error) {
          if (!signal.aborted && isCurrentRefresh()) {
          setUnreadCount(0);
          showBadgeLoadWarning('notification', error);
        }
      }
    };
    const refreshWishlistCount = async () => {
      const { isCurrentRefresh, signal } = claimBadgeRefresh('wishlist');
      if (!token) {
        setWishlistCount(0);
        return;
      }
      try {
        const res = await wishlistApi.getCount(0, { signal });
        if (isCurrentRefresh()) setWishlistCount(normalizeBadgeCount(res.data.count));
        } catch (error) {
          if (!signal.aborted && isCurrentRefresh()) {
          setWishlistCount(0);
          showBadgeLoadWarning('wishlist', error);
        }
      }
    };
    const refreshCouponCount = async () => {
      const { isCurrentRefresh, signal } = claimBadgeRefresh('coupons');
      if (!token) {
        setCouponCount(0);
        return;
      }
      try {
        const res = await couponApi.getAvailableByUser(0, { signal });
        if (isCurrentRefresh()) setCouponCount(normalizeBadgeCount(res.data.length));
        } catch (error) {
          if (!signal.aborted && isCurrentRefresh()) {
          setCouponCount(0);
          showBadgeLoadWarning('coupon', error);
        }
      }
    };
    const refreshLoyaltyPoints = async () => {
      const { isCurrentRefresh, signal } = claimBadgeRefresh('loyalty');
      if (!token || typeof loyaltyApi?.getMyLoyalty !== 'function') {
        setLoyaltyPoints(null);
        return;
      }
      try {
        const res = await loyaltyApi.getMyLoyalty({ signal });
        if (isCurrentRefresh()) {
          const numeric = Number(res?.data?.pointsBalance);
          setLoyaltyPoints(Number.isFinite(numeric) && numeric >= 0 ? Math.floor(numeric) : 0);
        }
      } catch (error) {
        if (!signal.aborted && isCurrentRefresh()) {
          reportNonBlockingError('Navbar.refreshLoyaltyBadge', error);
        }
      }
    };
    const refreshAccountBadgeCounts = async () => {
      // Payment instructions already perform order/payment verification and
      // polling. Keep the credentialed payment surface free of optional
      // account-counter requests. The account badges refresh when the user
      // navigates to another route or triggers their update events.
      if (isPaymentInstructionsRoute || disposed) return;
      await Promise.allSettled([
        refreshCartCount(),
        refreshUnreadCount(),
        refreshWishlistCount(),
        refreshCouponCount(),
        refreshAlertCount(),
        refreshLoyaltyPoints(),
      ]);
    };
    const refreshLocalCountsFromStorage = (event: StorageEvent) => {
      if (event.key === 'shop-product-compare') refreshCompareCount();
      if (event.key === 'shop-stock-alerts') queueMergedRefresh('alerts', refreshAlertCount);
      if (event.key === 'shop-guest-cart') queueMergedRefresh('cart', refreshCartCount);
    };
    const refreshCartCountFromEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ items?: CartItem[] }>).detail;
      if (Array.isArray(detail?.items)) {
        cancelMergedRefresh('cart');
        badgeAbortControllers.cart?.abort();
        delete badgeAbortControllers.cart;
        const count = detail.items.reduce((sum, item) => sum + normalizeBadgeCount(item.quantity), 0);
        setCartCount(count);
        return;
      }
      queueMergedRefresh('cart', refreshCartCount);
    };
    const refreshAlertCountFromEvent = (event?: Event) => {
      if (loadingAlertIds) return;
      const detail = (event as CustomEvent<StockAlertsUpdatedEventDetail | undefined>)?.detail;
      if (detail && Array.isArray(detail.productIds) && detail.productIds.length === 0) {
        cancelMergedRefresh('alerts');
        badgeAbortControllers.alerts?.abort();
        delete badgeAbortControllers.alerts;
        setAlertCount(0);
        return;
      }
      queueMergedRefresh('alerts', refreshAlertCount);
    };
    const refreshUnreadCountFromEvent = () => queueMergedRefresh('unread', refreshUnreadCount);
    const refreshWishlistCountFromEvent = () => queueMergedRefresh('wishlist', refreshWishlistCount);
    const refreshCouponCountFromEvent = () => queueMergedRefresh('coupons', refreshCouponCount);
    const refreshLoyaltyFromEvent = (event?: Event) => {
      const detail = (event as CustomEvent<LoyaltyUpdatedEventDetail | undefined>)?.detail;
      if (detail && detail.pointsBalance !== undefined && detail.pointsBalance !== null) {
        const numeric = Number(detail.pointsBalance);
        if (Number.isFinite(numeric) && numeric >= 0) {
          cancelMergedRefresh('loyalty');
          badgeAbortControllers.loyalty?.abort();
          delete badgeAbortControllers.loyalty;
          setLoyaltyPoints(Math.floor(numeric));
          return;
        }
      }
      queueMergedRefresh('loyalty', refreshLoyaltyPoints);
    };

    refreshCompareCount();
    if (!token) {
      refreshGuestCartCount();
      setUnreadCount(0);
      setWishlistCount(0);
      setCouponCount(0);
      setLoyaltyPoints(null);
      queueIdleRefresh(refreshAlertCount, 900);
    } else {
      queueIdleRefresh(refreshAccountBadgeCounts, 650);
    }

    window.addEventListener('shop:cart-updated', refreshCartCountFromEvent);
    window.addEventListener('shop:compare-updated', refreshCompareCount);
    window.addEventListener(STOCK_ALERTS_UPDATED_EVENT, refreshAlertCountFromEvent);
    window.addEventListener('shop:notifications-updated', refreshUnreadCountFromEvent);
    window.addEventListener('shop:wishlist-updated', refreshWishlistCountFromEvent);
    window.addEventListener('shop:coupons-updated', refreshCouponCountFromEvent);
    window.addEventListener(LOYALTY_UPDATED_EVENT, refreshLoyaltyFromEvent);
    window.addEventListener('storage', refreshLocalCountsFromStorage);
    return () => {
      disposed = true;
      idleTasks.forEach(cancelIdleTask);
      Object.values(badgeAbortControllers).forEach((controller) => controller?.abort());
      Object.values(refreshTimers).forEach((timerId) => {
        if (timerId !== undefined) window.clearTimeout(timerId);
      });
      window.removeEventListener('shop:cart-updated', refreshCartCountFromEvent);
      window.removeEventListener('shop:compare-updated', refreshCompareCount);
      window.removeEventListener(STOCK_ALERTS_UPDATED_EVENT, refreshAlertCountFromEvent);
      window.removeEventListener('shop:notifications-updated', refreshUnreadCountFromEvent);
      window.removeEventListener('shop:wishlist-updated', refreshWishlistCountFromEvent);
      window.removeEventListener('shop:coupons-updated', refreshCouponCountFromEvent);
      window.removeEventListener(LOYALTY_UPDATED_EVENT, refreshLoyaltyFromEvent);
      window.removeEventListener('storage', refreshLocalCountsFromStorage);
    };
  }, [isPaymentInstructionsRoute, showBadgeLoadWarning, token]);

  const handleLogout = () => {
    const loginUrl = buildLoginUrlFromWindow();
    logoutAuthSession();
    setCartCount(0);
    setUnreadCount(0);
    setWishlistCount(0);
    setCouponCount(0);
    setLoyaltyPoints(null);
    setOpenDropdowns({});
    badgeLoadWarningShown.current = false;
    navigate(loginUrl, { replace: true });
  };

  const handleSearch = (value: string) => {
    const trimmedKeyword = value.trim();
    if (trimmedKeyword.length > NAV_SEARCH_MAX_LENGTH) {
      announceAccessibleMessage(t('nav.searchLimitWarning', { count: NAV_SEARCH_MAX_LENGTH }), 'warning');
    }
    const keyword = trimmedKeyword.slice(0, NAV_SEARCH_MAX_LENGTH);
    if (keyword) {
      setSuggestOpen(false);
      setActiveSuggestIndex(-1);
      setRecentSearches(recordSearchHistoryTerm(keyword));
      navigate(`/products?keyword=${encodeURIComponent(keyword)}`);
    }
  };

  const searchBySuggestion = (key: string) => {
    const canonicalQuery = POPULAR_SUGGESTION_QUERY_BY_KEY[key];
    const keyword = normalizeNavKeyword(canonicalQuery || t(key));
    if (keyword) navigate(`/products?keyword=${encodeURIComponent(keyword)}`);
  };

  const searchByKeyword = (keyword: string) => {
    const normalizedKeyword = normalizeNavKeyword(keyword);
    if (normalizedKeyword) navigate(`/products?keyword=${encodeURIComponent(normalizedKeyword)}`);
  };

  const trimmedSearchQuery = normalizeNavKeyword(searchQuery);
  const popularSuggestionTerms = useMemo(
    () => POPULAR_SUGGESTIONS
      .map((item) => ({ key: item.key, label: normalizeNavKeyword(t(item.key)), query: item.query }))
      .filter((item) => Boolean(item.label)),
    [t],
  );
  const resolvedTrendingKeywords = useMemo(
    () => (trendingData && trendingData.keywords.length > 0
      ? trendingData.keywords.map((term) => ({ key: term, label: term, query: term }))
      : popularSuggestionTerms),
    [popularSuggestionTerms, trendingData],
  );
  const trendingCategories = useMemo(
    () => (trendingData?.categories ?? []),
    [trendingData],
  );

  useEffect(() => {
    setSuggestOpen(false);
    setActiveSuggestIndex(-1);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!suggestOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(event.target as Node)) {
        setSuggestOpen(false);
        setActiveSuggestIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [suggestOpen]);

  useEffect(() => {
    trendingLoadedRef.current = false;
    setTrendingData(null);
    setSuggestData(null);
    setActiveSuggestIndex(-1);
  }, [language]);

  useEffect(() => {
    if (!suggestOpen || trendingLoadedRef.current || typeof searchApi?.trending !== 'function') {
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    searchApi.trending(NAV_SEARCH_SUGGEST_LIMIT, { signal: abortController.signal })
      .then((response) => {
        if (disposed || abortController.signal.aborted) return;
        trendingLoadedRef.current = true;
        const payload = response?.data;
        const keywords = Array.isArray(payload?.keywords)
          ? payload.keywords.map((kw) => normalizeNavKeyword(String(kw || ''))).filter(Boolean).slice(0, NAV_SEARCH_SUGGEST_LIMIT)
          : [];
        const categories = Array.isArray(payload?.categories)
          ? payload.categories.filter((cat) => Boolean(cat && cat.id > 0 && cat.name))
          : [];
        setTrendingData({ keywords, categories });
      })
      .catch((error: unknown) => {
        if (disposed || abortController.signal.aborted) return;
        trendingLoadedRef.current = true;
        reportNonBlockingError('Navbar.fetchTrendingSearch', error);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [suggestOpen, language]);

  useEffect(() => {
    if (!suggestOpen || !trimmedSearchQuery) {
      suggestAbortRef.current?.abort();
      suggestAbortRef.current = null;
      suggestSeqRef.current += 1;
      setSuggestLoading(false);
      setSuggestError(false);
      setSuggestData(null);
      setActiveSuggestIndex(-1);
      return;
    }

    let disposed = false;
    setSuggestLoading(true);
    setSuggestError(false);
    const debounceTimer = window.setTimeout(() => {
      if (disposed) return;
      if (typeof searchApi?.suggest !== 'function') {
        setSuggestLoading(false);
        setSuggestError(true);
        setSuggestData(null);
        return;
      }
      suggestAbortRef.current?.abort();
      const abortController = createApiAbortController();
      suggestAbortRef.current = abortController;
      const requestSeq = suggestSeqRef.current + 1;
      suggestSeqRef.current = requestSeq;
      const isCurrentSuggest = () => (
        !disposed
        && suggestSeqRef.current === requestSeq
        && suggestAbortRef.current === abortController
        && !abortController.signal.aborted
      );
      searchApi.suggest(trimmedSearchQuery, NAV_SEARCH_SUGGEST_LIMIT, { signal: abortController.signal })
        .then((response) => {
          if (!isCurrentSuggest()) return;
          const payload = response?.data;
          setSuggestData({
            keywords: Array.isArray(payload?.keywords) ? payload.keywords : [],
            categories: Array.isArray(payload?.categories) ? payload.categories : [],
            products: Array.isArray(payload?.products) ? payload.products : [],
          });
          setSuggestLoading(false);
          setSuggestError(false);
          setActiveSuggestIndex(-1);
        })
        .catch((error) => {
          if (!isCurrentSuggest()) return;
          reportNonBlockingError('Navbar.fetchSearchSuggestions', error);
          setSuggestData(null);
          setSuggestLoading(false);
          setSuggestError(true);
          setActiveSuggestIndex(-1);
        })
        .finally(() => {
          if (suggestAbortRef.current === abortController) {
            suggestAbortRef.current = null;
          }
        });
    }, NAV_SEARCH_SUGGEST_DEBOUNCE_MS);

    return () => {
      disposed = true;
      window.clearTimeout(debounceTimer);
      suggestAbortRef.current?.abort();
      suggestAbortRef.current = null;
    };
  }, [suggestOpen, trimmedSearchQuery, language]);

  const suggestOptions = useMemo<NavSuggestOption[]>(() => {
    const options: NavSuggestOption[] = [];
    if (!trimmedSearchQuery) {
      recentSearches.slice(0, 5).forEach((term, index) => {
        options.push({ id: `${suggestListboxId}-recent-${index}`, kind: 'recent', value: term });
      });
      resolvedTrendingKeywords.forEach((item, index) => {
        options.push({ id: `${suggestListboxId}-popular-${index}`, kind: 'popular', value: item.label, query: item.query });
      });
      trendingCategories.forEach((category) => {
        options.push({ id: `${suggestListboxId}-trending-cat-${category.id}`, kind: 'category', category });
      });
      return options;
    }

    if (suggestData) {
      suggestData.keywords.forEach((value, index) => {
        options.push({ id: `${suggestListboxId}-kw-${index}`, kind: 'keyword', value });
      });
      suggestData.categories.forEach((category) => {
        options.push({ id: `${suggestListboxId}-cat-${category.id}`, kind: 'category', category });
      });
      suggestData.products.forEach((product) => {
        options.push({ id: `${suggestListboxId}-prod-${product.id}`, kind: 'product', product });
      });
    } else if (suggestError) {
      recentSearches.slice(0, 3).forEach((term, index) => {
        options.push({ id: `${suggestListboxId}-fallback-recent-${index}`, kind: 'recent', value: term });
      });
      resolvedTrendingKeywords.forEach((item, index) => {
        options.push({ id: `${suggestListboxId}-fallback-popular-${index}`, kind: 'popular', value: item.label, query: item.query });
      });
    }

    options.push({ id: `${suggestListboxId}-view-all`, kind: 'view-all', value: trimmedSearchQuery });
    return options;
  }, [recentSearches, resolvedTrendingKeywords, suggestData, suggestError, suggestListboxId, trendingCategories, trimmedSearchQuery]);

  const showSuggestDropdown = suggestOpen && (Boolean(trimmedSearchQuery) || suggestOptions.length > 0);
  const activeSuggestOption = activeSuggestIndex >= 0 && activeSuggestIndex < suggestOptions.length
    ? suggestOptions[activeSuggestIndex]
    : null;
  const activeSuggestOptionId = showSuggestDropdown && activeSuggestOption ? activeSuggestOption.id : undefined;

  useEffect(() => {
    const isElementVisible = (element: HTMLElement): boolean => {
      let current: HTMLElement | null = element;
      while (current) {
        if (current.hidden || current.getAttribute('aria-hidden') === 'true') {
          return false;
        }
        const style = window.getComputedStyle(current);
        if (style.display === 'none' || style.visibility === 'hidden') {
          return false;
        }
        current = current.parentElement;
      }
      return true;
    };

    const handleGlobalSearchShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (hasActiveFocusTrap()) return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tagName = target.tagName;
        if (
          tagName === 'INPUT'
          || tagName === 'TEXTAREA'
          || tagName === 'SELECT'
          || target.isContentEditable
          || Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'))
        ) {
          return;
        }
      }
      const searchInput = searchBoxRef.current?.querySelector('input');
      if (!searchInput || searchInput.disabled || !isElementVisible(searchInput)) return;
      event.preventDefault();
      searchInput.focus({ preventScroll: false });
      searchInput.select();
      setSuggestOpen(true);
    };
    window.addEventListener('keydown', handleGlobalSearchShortcut);
    return () => window.removeEventListener('keydown', handleGlobalSearchShortcut);
  }, []);

  useLayoutEffect(() => {
    const input = searchBoxRef.current?.querySelector('input');
    if (!input) return;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-haspopup', 'listbox');
    input.setAttribute('aria-expanded', String(showSuggestDropdown));
    input.setAttribute('aria-controls', suggestListboxId);
    input.setAttribute('aria-keyshortcuts', '/');
    if (activeSuggestOptionId) {
      input.setAttribute('aria-activedescendant', activeSuggestOptionId);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }, [activeSuggestOptionId, showSuggestDropdown, suggestListboxId]);

  const selectSuggestOption = (option: NavSuggestOption) => {
    setSuggestOpen(false);
    setActiveSuggestIndex(-1);
    if (option.kind === 'category') {
      navigate(`/products?categoryId=${option.category.id}`);
      return;
    }
    if (option.kind === 'product') {
      navigate(`/products/${option.product.id}`);
      return;
    }
    if (option.kind === 'popular') {
      setSearchQuery(option.value);
      handleSearch(option.query || option.value);
      return;
    }
    setSearchQuery(option.value);
    handleSearch(option.value);
  };

  const clearRecentSearchHistory = () => {
    setRecentSearches([]);
    writeSearchHistory([]);
    setActiveSuggestIndex(-1);
  };

  const handleSearchKeyDownCapture = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!suggestOpen) {
        setSuggestOpen(true);
        setActiveSuggestIndex(suggestOptions.length > 0 ? 0 : -1);
        return;
      }
      if (suggestOptions.length === 0) return;
      setActiveSuggestIndex((current) => (current + 1) % suggestOptions.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!suggestOpen) {
        setSuggestOpen(true);
        setActiveSuggestIndex(suggestOptions.length > 0 ? suggestOptions.length - 1 : -1);
        return;
      }
      if (suggestOptions.length === 0) return;
      setActiveSuggestIndex((current) => (current <= 0 ? suggestOptions.length - 1 : current - 1));
      return;
    }
    if (event.key === 'Escape') {
      if (suggestOpen) {
        event.preventDefault();
        event.stopPropagation();
        setSuggestOpen(false);
        setActiveSuggestIndex(-1);
      }
      return;
    }
    if (event.key === 'Enter') {
      if (showSuggestDropdown && activeSuggestOption) {
        event.preventDefault();
        event.stopPropagation();
        selectSuggestOption(activeSuggestOption);
        return;
      }
      setSuggestOpen(false);
      setActiveSuggestIndex(-1);
    }
  };

  const optionIndexById = useMemo(() => {
    const map = new Map<string, number>();
    suggestOptions.forEach((option, index) => map.set(option.id, index));
    return map;
  }, [suggestOptions]);

  const hasSuggestResults = Boolean(
    suggestData && (
      suggestData.keywords.length > 0
      || suggestData.categories.length > 0
      || suggestData.products.length > 0
    ),
  );

  const guestActionItems = [
    { key: 'register', label: t('nav.register'), to: '/register', primary: true },
    { key: 'login', label: t('nav.login'), to: '/login', primary: false },
  ];
  const dogToysKeyword = t('nav.petKeywords.dogToys');
  const dogLeashKeyword = t('nav.petKeywords.dogLeash');
  const dogBedKeyword = t('nav.petKeywords.dogBed');
  const catToysKeyword = t('nav.petKeywords.catToys');
  const catBedKeyword = t('nav.petKeywords.catBed');
  const smallPetsKeyword = t('nav.petKeywords.smallPets');
  const walkingKeyword = t('nav.petKeywords.walking');
  const sleepingKeyword = t('nav.petKeywords.sleeping');
  const petNavItems = [
    {
      key: 'dog',
      label: t('nav.petNav.dog'),
      active: isProductKeywordActive('dog', 'puppy', t('nav.petNav.dog').toLowerCase()),
      children: [
        { key: 'dog-toys', label: t('nav.petNav.dogToys'), keyword: dogToysKeyword },
        { key: 'dog-walking', label: t('nav.petNav.dogWalking'), keyword: dogLeashKeyword },
        { key: 'dog-beds', label: t('nav.petNav.dogBeds'), keyword: dogBedKeyword },
      ],
    },
    {
      key: 'cat',
      label: t('nav.petNav.cat'),
      active: isProductKeywordActive('cat', 'kitten', t('nav.petNav.cat').toLowerCase()),
      children: [
        { key: 'cat-toys', label: t('nav.petNav.catToys'), keyword: catToysKeyword },
        { key: 'cat-sleeping', label: t('nav.petNav.catBeds'), keyword: catBedKeyword },
        { key: 'cat-smart', label: t('nav.petNav.catSmart'), to: `/products?collection=smart-devices&keyword=${encodeURIComponent(t('nav.petNav.cat'))}` },
      ],
    },
    { key: 'small-pets', label: t('nav.petNav.smallPets'), active: isProductKeywordActive('small pets', smallPetsKeyword.toLowerCase()), keyword: smallPetsKeyword },
    { key: 'walking', label: t('nav.petNav.walking'), active: isProductKeywordActive('walking', walkingKeyword.toLowerCase()), keyword: walkingKeyword },
    { key: 'sleeping', label: t('nav.petNav.sleeping'), active: isProductKeywordActive('sleeping', sleepingKeyword.toLowerCase()), keyword: sleepingKeyword },
    { key: 'smart-devices', label: t('nav.petNav.smartDevices'), active: isSmartDevicesActive, to: '/products?collection=smart-devices' },
    { key: 'pet-finder', label: t('nav.petFinder'), active: isPathActive(['/pet-finder']), to: '/pet-finder' },
    { key: 'pet-gallery', label: t('nav.petGallery'), active: isPathActive(['/pet-gallery']), to: '/pet-gallery' },
  ];

  const renderPetNavButton = (item: typeof petNavItems[number], expanded?: boolean) => {
    const hasMenu = 'children' in item && Boolean(item.children);
    return (
    <button
      key={item.key}
      type="button"
      aria-current={item.active ? 'page' : undefined}
      aria-haspopup={hasMenu ? 'menu' : undefined}
      aria-expanded={hasMenu ? expanded === true : undefined}
      className={item.active ? 'shop-nav__megaButton shop-nav__megaButton--active' : 'shop-nav__megaButton'}
      onClick={() => {
        if ('to' in item && item.to) {
          navigate(item.to);
          return;
        }
        if ('keyword' in item && item.keyword) {
          searchByKeyword(item.keyword);
        }
      }}
    >
      {item.label}
    </button>
    );
  };

  const renderAnnouncement = (announcement: SiteAnnouncementPublic) => {
    const text = announcement.content || announcement.title;
    const linkUrl = normalizeAnnouncementLink(announcement.linkUrl);
    if (!linkUrl) {
      return <span key={announcement.id || text}>{text}</span>;
    }
    if (/^https?:\/\//i.test(linkUrl)) {
      return (
        <a key={announcement.id || text} href={linkUrl} target="_blank" rel="noopener noreferrer">
          {text}
        </a>
      );
    }
    return (
      <Link key={announcement.id || text} to={linkUrl}>
        {text}
      </Link>
    );
  };
  const tickerAnnouncements = announcements.length > 0 && announcements.length < 3
    ? Array.from({ length: Math.ceil(4 / announcements.length) }).flatMap(() => announcements)
    : announcements;
  const announcementClassName = `shop-nav__announcement${announcementPaused ? ' shop-nav__announcement--paused' : ''}`;
  const announcementToggleLabel = announcementPaused ? t('nav.resumeAnnouncements') : t('nav.pauseAnnouncements');

  const bottomBar = (
    <nav className={bottomBarClassName} aria-label={t('nav.mobileBottomNav')}>
      <Link to="/" className={location.pathname === '/' ? 'shop-nav__bottomItem shop-nav__bottomItem--home shop-nav__bottomItem--active' : 'shop-nav__bottomItem shop-nav__bottomItem--home'} aria-current={location.pathname === '/' ? 'page' : undefined}>
        <ShopIcon path={SI.home} />
        <span>{t('nav.ariaHome')}</span>
      </Link>
      <Link to="/products" className={isProductsActive ? 'shop-nav__bottomItem shop-nav__bottomItem--products shop-nav__bottomItem--active' : 'shop-nav__bottomItem shop-nav__bottomItem--products'} aria-current={isProductsActive ? 'page' : undefined}>
        <ShopIcon path={SI.shopping} />
        <span>{t('nav.products')}</span>
      </Link>
      <Link to="/coupons" className={isCouponsActive ? 'shop-nav__bottomItem shop-nav__bottomItem--coupons shop-nav__bottomItem--active' : 'shop-nav__bottomItem shop-nav__bottomItem--coupons'} aria-current={isCouponsActive ? 'page' : undefined}>
        <ShopIcon path={SI.gift} />
        <span>{t('nav.coupons')}</span>
      </Link>
      <Link to="/cart" className={isCartActive ? 'shop-nav__bottomItem shop-nav__bottomItem--cart shop-nav__bottomItem--active' : 'shop-nav__bottomItem shop-nav__bottomItem--cart'} aria-label={cartBadgeLabel} title={cartBadgeLabel} aria-current={isCartActive ? 'page' : undefined}>
        {renderCartBadge()}
        <span>{t('pages.cart.title')}</span>
      </Link>
      {!nativeBottomNav && showAndroidDownloadLink ? (
        androidApkUrl ? (
          <a href={androidApkUrl} download className="shop-nav__bottomItem shop-nav__bottomItem--app" aria-label={t('nav.downloadAndroid')} title={t('nav.downloadAndroid')}>
            <ShopIcon path={SI.download} />
            <span>{t('nav.mobileAppShort')}</span>
          </a>
        ) : (
          <button
            type="button"
            className="shop-nav__bottomItem shop-nav__bottomItem--app"
            onClick={handleAndroidDownloadUnavailable}
            aria-label={androidDownloadActionLabel}
            title={androidDownloadActionLabel}
          >
            <ShopIcon path={SI.download} />
            <span>{t('nav.mobileAppShort')}</span>
          </button>
        )
      ) : null}
      <Link
        to={token ? '/profile' : '/login'}
        className={isAccountActive ? 'shop-nav__bottomItem shop-nav__bottomItem--account shop-nav__bottomItem--active' : 'shop-nav__bottomItem shop-nav__bottomItem--account'}
        aria-current={isAccountActive ? 'page' : undefined}
      >
        <ShopIcon path={SI.user} />
        <span>{bottomAccountLabel}</span>
      </Link>
    </nav>
  );

  return (
    <>
      <header className={`shop-nav shop-nav--${language}`}>
      {!announcementDismissed ? (
      <div
        className={announcementClassName}
        data-store-policy={tickerAnnouncements.length === 0 || undefined}
        role="status"
        aria-label={t('nav.announcements')}
        aria-live="polite"
        aria-atomic="false"
        aria-relevant="additions text"
        aria-roledescription={t('nav.announcementTicker')}
      >
        <div className="shop-nav__announcementControls">
          {tickerAnnouncements.length > 0 && <button
            type="button"
            className="shop-nav__announcementToggle"
            aria-label={announcementToggleLabel}
            title={announcementToggleLabel}
            aria-pressed={announcementPaused}
            onClick={() => setAnnouncementPaused((current) => !current)}
          >
            {announcementPaused ? <ShopIcon path={SI.play} /> : <ShopIcon path={SI.pause} />}
          </button>}
          <button
            type="button"
            className="shop-nav__announcementDismiss"
            aria-label={t('common.close', { defaultValue: 'Close' })}
            title={t('common.close', { defaultValue: 'Close' })}
            onClick={() => setAnnouncementDismissed(true)}
          >
            <ShopIcon path={SI.close} />
          </button>
        </div>
        <div className="shop-nav__ticker">
          {tickerAnnouncements.length > 0 ? tickerAnnouncements.map((announcement, index) => (
            <React.Fragment key={`${announcement.id || announcement.title}-${index}`}>
              {renderAnnouncement(announcement)}
            </React.Fragment>
          )) : (
            <>
              <span>{freeShippingThresholdText}</span>
              <Link to="/coupons" className="shop-nav__tickerAd">{t('nav.coupons')}</Link>
              {returnWindowDays && <span>{t('nav.easyReturns', { days: returnWindowDays })}</span>}
            </>
          )}
        </div>
      </div>
      ) : null}
      <div className="shop-nav__top">
        <div className="shop-nav__inner">
          <div className="shop-nav__links">
            {canAccessAdmin ? (
              <Link to={adminPath}>{t('nav.sell')}</Link>
            ) : (
              <Link className={isProductsActive ? 'shop-nav__linkActive' : undefined} to="/products" aria-current={isProductsActive ? 'page' : undefined}>{t('nav.products')}</Link>
            )}
            <Link className={isPathActive(['/coupons']) ? 'shop-nav__linkActive' : undefined} to="/coupons" aria-current={isPathActive(['/coupons']) ? 'page' : undefined}>{t('nav.download')}</Link>
            {showAndroidDownloadLink ? (
              nativeBottomNav ? (
                <button
                  type="button"
                  className="shop-nav__downloadLink"
                  onClick={openNativeAndroidDownload}
                  disabled={openingAndroidApk}
                  aria-label={t('nav.downloadAndroid')}
                  title={t('nav.downloadAndroid')}
                >
                  <ShopIcon path={SI.download} /> {t('nav.downloadAndroid')}
                </button>
              ) : (
                androidApkUrl ? (
                  <a href={androidApkUrl} download className="shop-nav__downloadLink" aria-label={t('nav.downloadAndroid')} title={t('nav.downloadAndroid')}>
                    <ShopIcon path={SI.download} /> {t('nav.downloadAndroid')}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="shop-nav__downloadLink"
                    onClick={handleAndroidDownloadUnavailable}
                    aria-label={androidDownloadActionLabel}
                    title={androidDownloadActionLabel}
                  >
                    <ShopIcon path={SI.download} /> {t('nav.downloadAndroid')}
                  </button>
                )
              )
            ) : null}
            <Link className={isDealsActive ? 'shop-nav__linkActive' : undefined} to="/products?discount=true" aria-current={isDealsActive ? 'page' : undefined}>{t('nav.followDeals')}</Link>
            <Link className={isSeckillActive ? 'shop-nav__linkActive' : undefined} to="/seckill" aria-current={isSeckillActive ? 'page' : undefined}><ShopIcon path={SI.thunder} /> {t('nav.seckill')}</Link>
          </div>
          <div className="shop-nav__links shop-nav__links--right">
            <Link className={isPathActive(['/track-order']) ? 'shop-nav__linkActive' : undefined} to="/track-order" aria-current={isPathActive(['/track-order']) ? 'page' : undefined}>{t('nav.trackOrder')}</Link>
            <button type="button" onClick={openSupport}>{t('nav.help')}</button>
            <ShopSelect
              ariaLabel={t('nav.language')}
              className="shop-nav__language"
              size="small"
              value={language}
              open={isDropdownOpen('top-language')}
              onOpenChange={(open) => setDropdownOpen('top-language', open)}
              onChange={(value) => setLanguage(value as Language)}
              popupClassName="shop-nav__select-popup"
              popupZIndex={NAV_POPUP_Z_INDEX}
              options={languageOptions.map((item) => ({ ...item, className: language === item.value ? 'shop-nav__select-option-current' : undefined }))}
            />
            <ShopSelect
              ariaLabel={t('nav.currency')}
              className="shop-nav__currency"
              size="small"
              value={currency}
              open={isDropdownOpen('top-currency')}
              onOpenChange={(open) => setDropdownOpen('top-currency', open)}
              onChange={(value) => {
                const nextCurrency = value as CurrencyCode;
                setCurrency(nextCurrency);
              }}
              popupClassName="shop-nav__select-popup"
              popupZIndex={NAV_POPUP_Z_INDEX}
              options={currencyOptions.map((item) => ({ ...item, className: currency === item.value ? 'shop-nav__select-option-current' : undefined }))}
            />
            {token ? (
              <>
                {activePet ? (
                  <ShopDropdown
                    className="shop-nav__activePetDropdown"
                    popupClassName="shop-nav__dropdown-popup"
                    popupZIndex={NAV_POPUP_Z_INDEX}
                    open={isDropdownOpen('active-pet')}
                    onOpenChange={(open) => setDropdownOpen('active-pet', open)}
                    items={activePetDropdownItems}
                  >
                    <button
                      type="button"
                      className="shop-nav__activePetPill"
                      data-testid="nav-active-pet-pill"
                      aria-label={`${t('nav.switchPet')}: ${activePet.name}`}
                      title={t('nav.switchPet')}
                      aria-haspopup="menu"
                      aria-expanded={isDropdownOpen('active-pet')}
                    >
                      <ShopIcon path={SI.heart} />
                      <span className="shop-nav__activePetPillName">
                        {t('nav.activePetPill', { name: activePet.name })}
                      </span>
                      <span className="shop-nav__activePetCaret" aria-hidden="true">▾</span>
                    </button>
                  </ShopDropdown>
                ) : null}
                {loyaltyPoints !== null ? (
                  <Link
                    to="/profile?tab=rewards"
                    className="shop-nav__loyaltyPill"
                    data-testid="nav-loyalty-pill"
                    aria-label={t('nav.loyaltyPointsAria', { points: loyaltyPoints.toLocaleString() })}
                    title={t('nav.loyaltyPointsAria', { points: loyaltyPoints.toLocaleString() })}
                  >
                    <ShopIcon path={SI.star} />
                    <span>{t('nav.loyaltyPointsBadge', { points: loyaltyPoints.toLocaleString() })}</span>
                  </Link>
                ) : null}
                <Link to="/profile">
                  <ShopIcon path={SI.user} /> {username || t('nav.account')}
                </Link>
                <button type="button" onClick={handleLogout}>{t('nav.logout')}</button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="shop-nav__main">
        <div className="shop-nav__inner shop-nav__inner--main">
          <Link to="/" className={location.pathname === '/' ? 'shop-nav__brand shop-nav__brand--active' : 'shop-nav__brand'} aria-label={t('nav.ariaHome')} aria-current={location.pathname === '/' ? 'page' : undefined}>
            <span className="shop-nav__brandIcon"><ShopIcon path={SI.shop} /></span>
            <span className="shop-nav__brandCopy">
              <strong>{t('common.brand')}</strong>
              <small>{t('home.heroEyebrow')}</small>
            </span>
          </Link>

          <div className="shop-nav__search">
            <div className="shop-nav__searchShell">
              <div className="shop-nav__searchIntro">
                <strong>{t('home.heroTitle')}</strong>
                <span>
                  {navHighlights.map((highlight, index) => (
                    <React.Fragment key={index}>
                      {index > 0 ? ' / ' : ''}
                      {highlight}
                    </React.Fragment>
                  ))}
                </span>
              </div>
              <div
                ref={searchBoxRef}
                className="shop-nav__searchBar"
                onFocusCapture={(event) => {
                  if (event.target instanceof HTMLInputElement) {
                    setSuggestOpen(true);
                  }
                }}
                onBlurCapture={(event) => {
                  const nextFocused = event.relatedTarget as Node | null;
                  if (!nextFocused || !searchBoxRef.current?.contains(nextFocused)) {
                    setSuggestOpen(false);
                    setActiveSuggestIndex(-1);
                  }
                }}
                onKeyDownCapture={handleSearchKeyDownCapture}
              >
                <ShopSearchField
                  className="shop-nav__searchField"
                  size="large"
                  value={searchQuery}
                  onChange={(nextValue) => {
                    setSearchQuery(nextValue);
                    setSuggestOpen(true);
                  }}
                  placeholder={t('nav.searchPlaceholder')}
                  ariaLabel={navSearchActionLabel}
                  title={`${navSearchActionLabel} (${t('nav.searchShortcutHint')})`}
                  submitLabel={navSearchActionLabel}
                  clearLabel={t('common.clear', { defaultValue: 'Clear' })}
                  onSearch={handleSearch}
                  allowClear
                  showSubmit
                />
                {!searchQuery ? (
                  <kbd
                    className="shop-nav__searchShortcut"
                    aria-hidden="true"
                    title={t('nav.searchShortcutHint')}
                  >
                    /
                  </kbd>
                ) : null}
                {showSuggestDropdown ? (
                  <div
                    id={suggestListboxId}
                    role="listbox"
                    aria-label={t('nav.searchSuggestKeywords')}
                    className="shop-nav__suggestDropdown"
                    data-nav-search-suggest="true"
                  >
                    {!trimmedSearchQuery ? (
                      <>
                        {recentSearches.length > 0 ? (
                          <div className="shop-nav__suggestSection">
                            <div className="shop-nav__suggestSectionHeader">
                              <span>{t('pages.productList.recentSearches')}</span>
                              <button
                                type="button"
                                className="shop-nav__suggestClearBtn"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={clearRecentSearchHistory}
                              >
                                {t('pages.productList.clearSearches')}
                              </button>
                            </div>
                            <div className="shop-nav__suggestChips">
                              {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'recent' }> => option.kind === 'recent').map((option) => {
                                const optionIndex = optionIndexById.get(option.id) ?? -1;
                                const isActive = optionIndex === activeSuggestIndex;
                                return (
                                  <button
                                    key={option.id}
                                    id={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    className={`shop-nav__suggestChip${isActive ? ' shop-nav__suggestChip--active' : ''}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                    onClick={() => selectSuggestOption(option)}
                                  >
                                    <ShopIcon path={SI.history} />
                                    <span>{option.value}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                        {resolvedTrendingKeywords.length > 0 ? (
                          <div className="shop-nav__suggestSection">
                            <div className="shop-nav__suggestSectionHeader">
                              <span>{t('nav.searchSuggestKeywords')}</span>
                            </div>
                            <div className="shop-nav__suggestChips">
                              {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'popular' }> => option.kind === 'popular').map((option) => {
                                const optionIndex = optionIndexById.get(option.id) ?? -1;
                                const isActive = optionIndex === activeSuggestIndex;
                                return (
                                  <button
                                    key={option.id}
                                    id={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    className={`shop-nav__suggestChip${isActive ? ' shop-nav__suggestChip--active' : ''}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                    onClick={() => selectSuggestOption(option)}
                                  >
                                    <ShopIcon path={SI.search} />
                                    <span>{option.value}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                        {trendingCategories.length > 0 ? (
                          <div className="shop-nav__suggestSection">
                            <div className="shop-nav__suggestSectionHeader">
                              <span>{t('nav.searchSuggestCategories')}</span>
                            </div>
                            <div className="shop-nav__suggestChips">
                              {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'category' }> => option.kind === 'category').map((option) => {
                                const optionIndex = optionIndexById.get(option.id) ?? -1;
                                const isActive = optionIndex === activeSuggestIndex;
                                return (
                                  <button
                                    key={option.id}
                                    id={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    className={`shop-nav__suggestChip${isActive ? ' shop-nav__suggestChip--active' : ''}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                    onClick={() => selectSuggestOption(option)}
                                  >
                                    <ShopIcon path={SI.filter} />
                                    <span>{option.category.name}</span>
                                    {option.category.productCount > 0 ? (
                                      <span className="shop-nav__suggestCategoryCount">
                                        {option.category.productCount}
                                      </span>
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <>
                        {suggestLoading && !hasSuggestResults ? (
                          <div className="shop-nav__suggestStatus" role="status" aria-live="polite">
                            {t('nav.searchSuggestLoading')}
                          </div>
                        ) : null}

                        {suggestData && suggestData.keywords.length > 0 ? (
                          <div className="shop-nav__suggestSection">
                            <div className="shop-nav__suggestSectionHeader">
                              <span>{t('nav.searchSuggestKeywords')}</span>
                            </div>
                            <div className="shop-nav__suggestList">
                              {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'keyword' }> => option.kind === 'keyword').map((option) => {
                                const optionIndex = optionIndexById.get(option.id) ?? -1;
                                const isActive = optionIndex === activeSuggestIndex;
                                return (
                                  <button
                                    key={option.id}
                                    id={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    className={`shop-nav__suggestOption${isActive ? ' shop-nav__suggestOption--active' : ''}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                    onClick={() => selectSuggestOption(option)}
                                  >
                                    <span className="shop-nav__suggestOptionIcon"><ShopIcon path={SI.search} /></span>
                                    <span className="shop-nav__suggestOptionText">
                                      {renderHighlightedMatch(option.value, trimmedSearchQuery)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}

                        {suggestData && suggestData.categories.length > 0 ? (
                          <div className="shop-nav__suggestSection">
                            <div className="shop-nav__suggestSectionHeader">
                              <span>{t('nav.searchSuggestCategories')}</span>
                            </div>
                            <div className="shop-nav__suggestList">
                              {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'category' }> => option.kind === 'category').map((option) => {
                                const optionIndex = optionIndexById.get(option.id) ?? -1;
                                const isActive = optionIndex === activeSuggestIndex;
                                return (
                                  <button
                                    key={option.id}
                                    id={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    className={`shop-nav__suggestOption${isActive ? ' shop-nav__suggestOption--active' : ''}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                    onClick={() => selectSuggestOption(option)}
                                  >
                                    <span className="shop-nav__suggestOptionIcon"><ShopIcon path={SI.filter} /></span>
                                    <span className="shop-nav__suggestOptionText">
                                      {renderHighlightedMatch(option.category.name, trimmedSearchQuery)}
                                    </span>
                                    {option.category.productCount > 0 ? (
                                      <span className="shop-nav__suggestCategoryCount">
                                        {t('nav.searchSuggestCategoryCount', { count: option.category.productCount })}
                                      </span>
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}

                        {suggestData && suggestData.products.length > 0 ? (
                          <div className="shop-nav__suggestSection">
                            <div className="shop-nav__suggestSectionHeader">
                              <span>{t('nav.searchSuggestProducts')}</span>
                            </div>
                            <div className="shop-nav__suggestList">
                              {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'product' }> => option.kind === 'product').map((option) => {
                                const optionIndex = optionIndexById.get(option.id) ?? -1;
                                const isActive = optionIndex === activeSuggestIndex;
                                const { product } = option;
                                const inStock = Number(product.stock ?? 0) > 0;
                                const displayPrice = product.effectivePrice ?? product.price;
                                return (
                                  <button
                                    key={option.id}
                                    id={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    className={`shop-nav__suggestOption shop-nav__suggestProduct${isActive ? ' shop-nav__suggestOption--active' : ''}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                    onClick={() => selectSuggestOption(option)}
                                  >
                                    <img
                                      className="shop-nav__suggestProductThumb"
                                      src={resolveProductImage(product.imageUrl || '') || productImageFallback}
                                      alt=""
                                      width={48}
                                      height={48}
                                      loading="lazy"
                                      decoding="async"
                                      onError={(event) => {
                                        if (event.currentTarget.src !== productImageFallback) {
                                          event.currentTarget.src = productImageFallback;
                                        }
                                      }}
                                    />
                                    <span className="shop-nav__suggestProductBody">
                                      <span className="shop-nav__suggestProductTitle">
                                        {renderHighlightedMatch(product.name, trimmedSearchQuery)}
                                      </span>
                                      <span className="shop-nav__suggestProductMeta">
                                        <span className="shop-nav__suggestProductPrice commerce-money">
                                          {formatMoney(displayPrice)}
                                        </span>
                                        <span className={`shop-nav__suggestProductStock ${inStock ? 'shop-nav__suggestProductStock--in' : 'shop-nav__suggestProductStock--out'}`}>
                                          {inStock ? t('nav.searchSuggestInStock') : t('nav.searchSuggestOutOfStock')}
                                        </span>
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}

                        {!suggestLoading && !suggestError && suggestData && !hasSuggestResults ? (
                          <div className="shop-nav__suggestStatus">
                            {t('nav.searchSuggestEmpty')}
                          </div>
                        ) : null}

                        {suggestError ? (
                          <div className="shop-nav__suggestSection">
                            <div className="shop-nav__suggestSectionHeader">
                              <span>{t('nav.searchSuggestKeywords')}</span>
                            </div>
                            <div className="shop-nav__suggestChips">
                              {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'recent' | 'popular' }> => option.kind === 'recent' || option.kind === 'popular').map((option) => {
                                const optionIndex = optionIndexById.get(option.id) ?? -1;
                                const isActive = optionIndex === activeSuggestIndex;
                                return (
                                  <button
                                    key={option.id}
                                    id={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isActive}
                                    className={`shop-nav__suggestChip${isActive ? ' shop-nav__suggestChip--active' : ''}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                    onClick={() => selectSuggestOption(option)}
                                  >
                                    <ShopIcon path={option.kind === 'recent' ? SI.history : SI.search} />
                                    <span>{option.value}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}

                        {suggestOptions.filter((option): option is Extract<NavSuggestOption, { kind: 'view-all' }> => option.kind === 'view-all').map((option) => {
                          const optionIndex = optionIndexById.get(option.id) ?? -1;
                          const isActive = optionIndex === activeSuggestIndex;
                          return (
                            <div key={option.id} className="shop-nav__suggestSection shop-nav__suggestSection--footer">
                              <button
                                id={option.id}
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                className={`shop-nav__suggestOption${isActive ? ' shop-nav__suggestOption--active' : ''}`}
                                onMouseDown={(event) => event.preventDefault()}
                                onMouseEnter={() => setActiveSuggestIndex(optionIndex)}
                                onClick={() => selectSuggestOption(option)}
                              >
                                <span className="shop-nav__suggestOptionIcon"><ShopIcon path={SI.search} /></span>
                                <span className="shop-nav__suggestOptionText">
                                  {t('nav.searchSuggestViewAll', { query: option.value })}
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="shop-nav__suggestions">
              {recentSearches.slice(0, 3).map((term) => (
                <button
                  key={`recent-${term}`}
                  type="button"
                  className="shop-nav__recentSuggestion"
                  aria-label={`${t('pages.productList.recentSearches')}: ${term}`}
                  title={term}
                  onClick={() => handleSearch(term)}
                >
                  {term}
                </button>
              ))}
              <button type="button" onClick={() => searchBySuggestion('nav.suggestions.dogToys')}>{t('nav.suggestions.dogToys')}</button>
              <button type="button" onClick={() => searchBySuggestion('nav.suggestions.catLitter')}>{t('nav.suggestions.catLitter')}</button>
              <button type="button" onClick={() => searchBySuggestion('nav.suggestions.petBeds')}>{t('nav.suggestions.petBeds')}</button>
              <button type="button" onClick={() => searchBySuggestion('nav.suggestions.leashes')}>{t('nav.suggestions.leashes')}</button>
            </div>
            <div className="shop-nav__searchSignals" aria-label={t('nav.help')}>
              <span>{trustFreeShippingText}</span>
              <span>{t('home.trust.easyReturns')}</span>
              <span>{t('home.trust.petSafe')}</span>
            </div>
            <div className="shop-nav__mobile-tools">
              <ShopSelect
                ariaLabel={t('nav.language')}
                className="shop-nav__language"
                size="small"
                value={language}
                open={isDropdownOpen('mobile-language')}
                onOpenChange={(open) => setDropdownOpen('mobile-language', open)}
                onChange={(value) => setLanguage(value as Language)}
                popupClassName="shop-nav__select-popup"
                popupZIndex={NAV_POPUP_Z_INDEX}
                options={languageOptions.map((item) => ({ ...item, className: language === item.value ? 'shop-nav__select-option-current' : undefined }))}
              />
              <ShopSelect
                ariaLabel={t('nav.currency')}
                className="shop-nav__currency"
                size="small"
                value={currency}
                open={isDropdownOpen('mobile-currency')}
                onOpenChange={(open) => setDropdownOpen('mobile-currency', open)}
                onChange={(value) => setCurrency(value as CurrencyCode)}
                popupClassName="shop-nav__select-popup"
                popupZIndex={NAV_POPUP_Z_INDEX}
                options={currencyOptions.map((item) => ({ ...item, className: currency === item.value ? 'shop-nav__select-option-current' : undefined }))}
              />
              {token ? (
                <Link to="/profile" className="shop-nav__mobile-profile">
                  <ShopIcon path={SI.user} /> {t('nav.account')}
                </Link>
              ) : null}
            </div>
          </div>

          <nav className="shop-nav__mega" aria-label={t('home.categories')}>
            {petNavItems.map((item) => {
              if ('children' in item && item.children) {
                const dropdownKey = `pet-${item.key}`;
                return (
                <ShopDropdown
                  key={item.key}
                  className="shop-nav__pet-dropdown"
                  popupClassName="shop-nav__dropdown-popup"
                  popupZIndex={NAV_POPUP_Z_INDEX}
                  open={isDropdownOpen(dropdownKey)}
                  onOpenChange={(open) => setDropdownOpen(dropdownKey, open)}
                  items={item.children.map((child) => ({
                    key: child.key,
                    label: child.label,
                    className: 'shop-nav__menu-action',
                    onClick: () => {
                      if ('to' in child && child.to) {
                        navigate(child.to);
                        return;
                      }
                      if ('keyword' in child && child.keyword) {
                        searchByKeyword(child.keyword);
                      }
                    },
                  }))}
                >
                  {renderPetNavButton(item, isDropdownOpen(dropdownKey))}
                </ShopDropdown>
                );
              }
              return renderPetNavButton(item);
            })}
          </nav>

          <div className="shop-nav__actions">
            {token ? (
              !nativeBottomNav ? (
                <button type="button" className="shop-nav__actionSummary" onClick={() => navigate('/profile')} aria-label={t('nav.account')}>
                  <span>{username || t('nav.account')}</span>
                  <strong>{communitySignalCount}</strong>
                </button>
              ) : null
            ) : (
              !nativeBottomNav ? (
                <button type="button" className="shop-nav__actionSummary shop-nav__actionSummary--guest" onClick={() => navigate('/register')} aria-label={t('nav.register')}>
                  <span>{t('nav.register')}</span>
                  <strong>{t('home.couponsExtra')}</strong>
                </button>
              ) : null
            )}
            {!token ? (
              <div className="shop-nav__guestCtas" aria-label={t('nav.account')}>
                {guestActionItems.map((item) => (
                  <Link
                    key={item.key}
                    to={item.to}
                    className={item.primary ? 'shop-nav__guestCta shop-nav__guestCta--primary' : 'shop-nav__guestCta'}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            ) : null}
            <ShopDropdown
              className="shop-nav__mobile-locale"
              popupClassName="shop-nav__dropdown-popup"
              popupZIndex={NAV_POPUP_Z_INDEX}
              open={isDropdownOpen('mobile-locale')}
              onOpenChange={(open) => setDropdownOpen('mobile-locale', open)}
              items={buildLocaleMenuItems()}
            >
              <button type="button" aria-label={`${t('nav.language')} / ${t('nav.currency')}`} aria-haspopup="menu" aria-expanded={isDropdownOpen('mobile-locale')}>
                <ShopIcon path={SI.global} />
              </button>
            </ShopDropdown>
            {token ? (
              <>
                <button type="button" className="shop-nav__mobile-orders" onClick={() => navigate('/profile?tab=orders')} aria-label={t('pages.profile.allOrders')}>
                  <ShopIcon path={SI.shopping} />
                </button>
                {!nativeBottomNav ? (
                  <Link to="/profile" className="shop-nav__mobile-auth" aria-label={t('nav.account')} title={t('nav.account')}><ShopIcon path={SI.user} /><span className="shop-nav__mobile-authText">{t('nav.account')}</span></Link>
                ) : null}
                <button type="button" className="shop-nav__secondary-action shop-nav__secondary-action--wishlist" onClick={() => navigate('/wishlist')} aria-label={wishlistBadgeLabel} title={wishlistBadgeLabel}>
                    <ShopBadge count={safeWishlistCount} size="small">
                    <ShopIcon path={SI.heart} />
                  </ShopBadge>
                </button>
                <button type="button" className="shop-nav__secondary-action shop-nav__secondary-action--notifications" onClick={() => navigate('/notifications')} aria-label={notificationsBadgeLabel} title={notificationsBadgeLabel}>
                    <ShopBadge count={safeUnreadCount} size="small">
                    <ShopIcon path={SI.bell} />
                  </ShopBadge>
                </button>
                <ShopDropdown
                  popupClassName="shop-nav__dropdown-popup"
                  popupZIndex={NAV_POPUP_Z_INDEX}
                  open={isDropdownOpen('account-more')}
                  onOpenChange={(open) => setDropdownOpen('account-more', open)}
                  items={[
                    ...(activePet ? [{
                      key: 'active-pet-switcher',
                      icon: <ShopIcon path={SI.heart} />,
                      label: t('nav.activePetPill', { name: activePet.name }),
                      children: activePetDropdownItems,
                    }] : []),
                    {
                      key: 'loyalty-rewards',
                      icon: <ShopIcon path={SI.star} />,
                      label: (
                        <span className="shop-nav__dropdownLoyalty">
                          <span>{t('nav.loyaltyRewards')}</span>
                          {loyaltyPoints !== null ? (
                            <span className="shop-nav__dropdownLoyaltyPill" data-testid="nav-dropdown-loyalty-points">
                              {t('nav.loyaltyPointsBadge', { points: loyaltyPoints.toLocaleString() })}
                            </span>
                          ) : null}
                        </span>
                      ),
                      onClick: () => navigate('/profile?tab=rewards'),
                    },
                    ...(androidDownloadMenuItem ? [androidDownloadMenuItem] : []),
                    {
                      key: 'locale-settings',
                      icon: <ShopIcon path={SI.global} />,
                      label: `${t('nav.language')} / ${t('nav.currency')}`,
                      children: buildLocaleMenuItems(),
                    },
                    ...(canAccessAdmin ? [{ key: 'sell', icon: <ShopIcon path={SI.shop} />, label: t('nav.sell'), onClick: () => navigate(adminPath) }] : []),
                    { key: 'pet-finder', icon: <ShopIcon path={SI.search} />, label: t('nav.petFinder'), onClick: () => navigate('/pet-finder') },
                    { key: 'pet-gallery', icon: <ShopIcon path={SI.shopping} />, label: t('nav.petGallery'), onClick: () => navigate('/pet-gallery') },
                    { key: 'deals', icon: <ShopIcon path={SI.gift} />, label: t('nav.followDeals'), onClick: () => navigate('/products?discount=true') },
                    { key: 'seckill', icon: <ShopIcon path={SI.thunder} />, label: t('nav.seckill'), onClick: () => navigate('/seckill') },
                    { key: 'track-order', icon: <ShopIcon path={SI.shopping} />, label: t('nav.trackOrder'), onClick: () => navigate('/track-order') },
                    { key: 'coupons', icon: <ShopIcon path={SI.gift} />, label: t('pages.coupons.title'), onClick: () => navigate('/coupons') },
                    { key: 'support', icon: <ShopIcon path={SI.support} />, label: t('nav.help'), onClick: openSupport },
                    { key: 'compare', icon: <ShopIcon path={SI.barChart} />, label: t('nav.ariaCompare'), onClick: () => navigate('/compare') },
                    { key: 'history', icon: <ShopIcon path={SI.history} />, label: t('nav.ariaHistory'), onClick: () => navigate('/history') },
                    { key: 'alerts', icon: <ShopIcon path={SI.alert} />, label: t('nav.ariaStockAlerts'), onClick: () => navigate('/stock-alerts') },
                  ]}
                >
                  <button type="button" className="shop-nav__secondary-action shop-nav__more-trigger" aria-label={utilityMenuBadgeLabel} title={utilityMenuBadgeLabel} aria-haspopup="menu" aria-expanded={isDropdownOpen('account-more')}>
                    <ShopBadge count={utilityMenuCount} size="small" overflowCount={99}>
                      <ShopIcon path={SI.ellipsis} />
                    </ShopBadge>
                  </button>
                </ShopDropdown>
                <button type="button" className="shop-nav__cart-action" data-nav-cart="true" onClick={() => dispatchDomEvent('shop:open-cart')} aria-label={cartBadgeLabel} title={cartBadgeLabel}>
                  {renderCartBadge()}
                </button>
                <button type="button" className="shop-nav__mobile-logout" onClick={handleLogout} aria-label={t('nav.logout')}>
                  <ShopIcon path={SI.logout} />
                </button>
                {canAccessAdmin ? (
                  <Link to={adminPath} className="shop-nav__admin">
                    <ShopIcon path={SI.settings} /> {t('common.admin')}
                  </Link>
                ) : null}
              </>
            ) : (
              <>
                {!nativeBottomNav ? (
                  <>
                    <Link to="/register" className="shop-nav__mobile-auth shop-nav__mobile-auth--primary" aria-label={t('nav.register')} title={t('nav.register')}><ShopIcon path={SI.userAdd} /><span className="shop-nav__mobile-authText">{t('nav.register')}</span></Link>
                    <Link to="/login" className="shop-nav__mobile-auth" aria-label={t('nav.login')} title={t('nav.login')}><ShopIcon path={SI.user} /><span className="shop-nav__mobile-authText">{t('nav.login')}</span></Link>
                  </>
                ) : null}
                <ShopDropdown
                  popupClassName="shop-nav__dropdown-popup"
                  popupZIndex={NAV_POPUP_Z_INDEX}
                  open={isDropdownOpen('guest-more')}
                  onOpenChange={(open) => setDropdownOpen('guest-more', open)}
                  items={[
                    { key: 'login', icon: <ShopIcon path={SI.user} />, label: t('nav.login'), onClick: () => navigate('/login') },
                    { key: 'register', icon: <ShopIcon path={SI.user} />, label: t('nav.register'), onClick: () => navigate('/register') },
                    { key: 'guest-divider', type: 'divider' },
                    {
                      key: 'locale-settings',
                      icon: <ShopIcon path={SI.global} />,
                      label: `${t('nav.language')} / ${t('nav.currency')}`,
                      children: buildLocaleMenuItems(),
                    },
                    { key: 'pet-finder', icon: <ShopIcon path={SI.search} />, label: t('nav.petFinder'), onClick: () => navigate('/pet-finder') },
                    { key: 'pet-gallery', icon: <ShopIcon path={SI.shopping} />, label: t('nav.petGallery'), onClick: () => navigate('/pet-gallery') },
                    { key: 'coupons', icon: <ShopIcon path={SI.gift} />, label: t('pages.coupons.title'), onClick: () => navigate('/coupons') },
                    { key: 'deals', icon: <ShopIcon path={SI.gift} />, label: t('nav.followDeals'), onClick: () => navigate('/products?discount=true') },
                    { key: 'seckill', icon: <ShopIcon path={SI.thunder} />, label: t('nav.seckill'), onClick: () => navigate('/seckill') },
                    { key: 'track-order', icon: <ShopIcon path={SI.shopping} />, label: t('nav.trackOrder'), onClick: () => navigate('/track-order') },
                    ...(androidDownloadMenuItem ? [androidDownloadMenuItem] : []),
                    { key: 'support', icon: <ShopIcon path={SI.support} />, label: t('nav.help'), onClick: openSupport },
                    { key: 'compare', icon: <ShopIcon path={SI.barChart} />, label: t('nav.ariaCompare'), onClick: () => navigate('/compare') },
                    { key: 'history', icon: <ShopIcon path={SI.history} />, label: t('nav.ariaHistory'), onClick: () => navigate('/history') },
                    { key: 'alerts', icon: <ShopIcon path={SI.alert} />, label: t('nav.ariaStockAlerts'), onClick: () => navigate('/stock-alerts') },
                  ]}
                >
                  <button type="button" className="shop-nav__secondary-action shop-nav__more-trigger" aria-label={utilityMenuBadgeLabel} title={utilityMenuBadgeLabel} aria-haspopup="menu" aria-expanded={isDropdownOpen('guest-more')}>
                    <ShopBadge count={utilityMenuCount} size="small" overflowCount={99}>
                      <ShopIcon path={SI.ellipsis} />
                    </ShopBadge>
                  </button>
                </ShopDropdown>
                <button type="button" className="shop-nav__cart-action" data-nav-cart="true" onClick={() => dispatchDomEvent('shop:open-cart')} aria-label={cartBadgeLabel} title={cartBadgeLabel}>
                  {renderCartBadge()}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      </header>
      {typeof document === 'undefined' ? bottomBar : createPortal(bottomBar, document.body)}
    </>
  );
};

export default Navbar;
