import { useNavigate } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Form, Table } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopMultiSelect from '../components/ShopMultiSelect';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopModal from '../components/ShopModal';
import ShopRangePicker from '../components/ShopRangePicker';
import ShopSwitch from '../components/ShopSwitch';
import ShopConfirm from '../components/ShopConfirm';
import { CopyOutlined, DeleteOutlined, EditOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import dayjs from 'dayjs';
import { adminApi } from '../api/admin';
import type { ApiRequestOptions } from '../api';
import type { Category, Coupon, CouponAdminSummary, PetBirthdayCouponConfig, Product, User } from '../types';
import { useLanguage } from '../i18n';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useMarket } from '../hooks/useMarket';
import { BASE_CURRENCY } from '../utils/market';
import { useDebounce } from '../hooks/useDebounce';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import {
  COUPONS_BIRTHDAY_CONFIG_PERMISSION,
  COUPONS_BIRTHDAY_RUN_PERMISSION,
  COUPONS_DELETE_PERMISSION,
  COUPONS_GRANT_PERMISSION,
  COUPONS_WRITE_PERMISSION,
} from '../utils/roles';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import { getCouponPayablePercent } from '../utils/couponCenter';
import ShopButton from '../components/ShopButton';
import InlineCopyButton from '../components/InlineCopyButton';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import './CouponManagement.css';

const Title = ShopTypography.Title;
const DEFAULT_COUPON_PAGE_SIZE = 10;
const validRangeStartInputId = 'coupon-management-valid-range-start';
const validRangeEndInputId = 'coupon-management-valid-range-end';
const formatBaseMxn = (value?: number | null) => `${BASE_CURRENCY} ${Number(value || 0).toFixed(2)}`;
type FormValidationError = { errorFields: unknown[] };
type CouponInsightFilter = 'active' | 'publicActive' | 'expiringSoon' | 'lowRemaining' | null;

const couponTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

const isFormValidationError = (error: unknown): error is FormValidationError => {
  if (!error || typeof error !== 'object') return false;
  return Array.isArray((error as { errorFields?: unknown }).errorFields);
};

const toPositiveNumberList = (values: unknown): number[] => {
  if (!Array.isArray(values)) return [];
  const seen = new Set<number>();
  const normalized: number[] = [];
  values.forEach((item) => {
    const parsed = Number(item);
    if (Number.isInteger(parsed) && parsed > 0 && !seen.has(parsed)) {
      seen.add(parsed);
      normalized.push(parsed);
    }
  });
  return normalized;
};

const CouponManagement: React.FC = () => {
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [knownUsersById, setKnownUsersById] = useState<Record<string, User>>({});
  const [scopeCategories, setScopeCategories] = useState<Category[]>([]);
  const [scopeProducts, setScopeProducts] = useState<Product[]>([]);
  const [knownScopeProductsById, setKnownScopeProductsById] = useState<Record<string, Product>>({});
  const [scopeOptionsLoading, setScopeOptionsLoading] = useState(false);
  const [scopeProductLookupLoading, setScopeProductLookupLoading] = useState(false);
  const [birthdayConfigExpanded, setBirthdayConfigExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [couponLoadError, setCouponLoadError] = useState<string | null>(null);
  const [couponSnapshotLoaded, setCouponSnapshotLoaded] = useState(false);
  const [birthdayCouponLoading, setBirthdayCouponLoading] = useState(false);
  const [birthdayConfigLoading, setBirthdayConfigLoading] = useState(true);
  const [birthdayConfigLoadError, setBirthdayConfigLoadError] = useState<string | null>(null);
  const [birthdayConfigLoaded, setBirthdayConfigLoaded] = useState(false);
  const [userLookupLoading, setUserLookupLoading] = useState(false);
  const [birthdayConfigSaving, setBirthdayConfigSaving] = useState(false);
  const [birthdayConfig, setBirthdayConfig] = useState<PetBirthdayCouponConfig | null>(null);
  const [couponSummary, setCouponSummary] = useState<CouponAdminSummary | null>(null);
  const [couponSubmitting, setCouponSubmitting] = useState(false);
  const [grantSubmitting, setGrantSubmitting] = useState(false);
  const [grantConfirmOpen, setGrantConfirmOpen] = useState(false);
  const [grantConfirmMeta, setGrantConfirmMeta] = useState<{ title: string; actionLabel: string; cancelLabel: string; userIds: number[] } | null>(null);
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebounce(keyword.trim(), 300);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [scopeFilter, setScopeFilter] = useState<string | undefined>();
  const [insightFilter, setInsightFilter] = useState<CouponInsightFilter>(null);
  const [pageState, setPageState] = useState({ page: 1, size: DEFAULT_COUPON_PAGE_SIZE, total: 0, totalPages: 0 });
  const [modalVisible, setModalVisible] = useState(false);
  const [grantVisible, setGrantVisible] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [clonedCouponDraft, setClonedCouponDraft] = useState<Coupon | null>(null);
  const [grantCoupon, setGrantCoupon] = useState<Coupon | null>(null);
  const [mutationPending, setMutationPending] = useState(false);
  const [copiedCodeId, setCopiedCodeId] = useState<number | null>(null);
  const [statusToggleId, setStatusToggleId] = useState<number | null>(null);
  const [selectedCouponKeys, setSelectedCouponKeys] = useState<React.Key[]>([]);
  const [batchStatusUpdating, setBatchStatusUpdating] = useState<'ACTIVE' | 'INACTIVE' | null>(null);
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
  } = useAdminPermissions();
  const [form] = Form.useForm();
  const [grantForm] = Form.useForm();
  const [birthdayConfigForm] = Form.useForm();
  const mountedRef = useRef(true);
  const pageSizeRef = useRef(DEFAULT_COUPON_PAGE_SIZE);
  const userSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const productSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyCodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const couponLoadSeqRef = useRef(0);
  const couponLoadAbortRef = useRef<AbortController | null>(null);
  const userLookupSeqRef = useRef(0);
  const userLookupAbortRef = useRef<AbortController | null>(null);
  const scopeProductLookupSeqRef = useRef(0);
  const scopeProductLookupAbortRef = useRef<AbortController | null>(null);
  const birthdayConfigSeqRef = useRef(0);
  const birthdayConfigAbortRef = useRef<AbortController | null>(null);
  const mutationRef = useRef(false);
  const mutationAbortRef = useRef<AbortController | null>(null);
  const grantPreparingRef = useRef(false);
  const couponType = Form.useWatch('couponType', form);
  const watchedThresholdAmount = Form.useWatch('thresholdAmount', form);
  const watchedReductionAmount = Form.useWatch('reductionAmount', form);
  const watchedDiscountPercent = Form.useWatch('discountPercent', form);
  const watchedMaxDiscountAmount = Form.useWatch('maxDiscountAmount', form);
  const watchedApplicableScope = Form.useWatch('applicableScope', form) as 'ALL' | 'CATEGORY' | 'PRODUCT' | undefined;
  const selectedApplicableProductIds = Form.useWatch('applicableProductIds', form) as Array<string | number> | undefined;
  const selectedGrantUserIds = Form.useWatch('userIds', grantForm) as Array<string | number> | undefined;
  const couponPaginationItemRender = useMemo(() => buildPaginationItemRender(
    `${t('common.previousPage')}: ${t('adminLayout.coupons')}`,
    `${t('common.nextPage')}: ${t('adminLayout.coupons')}`,
    `${t('common.previousPages')}: ${t('adminLayout.coupons')}`,
    `${t('common.nextPages')}: ${t('adminLayout.coupons')}`,
  ), [t]);
  const birthdayCouponType = Form.useWatch('couponType', birthdayConfigForm);
  const birthdayConfigEnabled = Form.useWatch('enabled', birthdayConfigForm);
  const birthdayThresholdAmount = Form.useWatch('thresholdAmount', birthdayConfigForm);
  const birthdayReductionAmount = Form.useWatch('reductionAmount', birthdayConfigForm);
  const birthdayDiscountPercent = Form.useWatch('discountPercent', birthdayConfigForm);
  const birthdayMaxDiscountAmount = Form.useWatch('maxDiscountAmount', birthdayConfigForm);
  const birthdayValidDays = Form.useWatch('validDays', birthdayConfigForm);
  const birthdayMaxBenefitsPerUser = Form.useWatch('maxBenefitsPerUser', birthdayConfigForm);
  const birthdayQuantityPerCoupon = Form.useWatch('totalQuantityPerCoupon', birthdayConfigForm);
  const { formatMoney } = useMarket();
  const formatOptionalBaseMxn = (value: unknown, allowZero = false) => {
    if (value === undefined || value === null || value === '') return '-';
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '-';
    return (allowZero ? amount >= 0 : amount > 0) ? formatBaseMxn(amount) : '-';
  };
  const canWriteCoupons = hasPermission(COUPONS_WRITE_PERMISSION);
  const canDeleteCoupons = hasPermission(COUPONS_DELETE_PERMISSION);
  const canGrantCoupons = hasPermission(COUPONS_GRANT_PERMISSION);
  const canRunBirthdayCoupons = hasPermission(COUPONS_BIRTHDAY_RUN_PERMISSION);
  const canConfigureBirthdayCoupons = hasPermission(COUPONS_BIRTHDAY_CONFIG_PERMISSION);
  const couponMutationDisabled = loading || Boolean(couponLoadError) || !couponSnapshotLoaded || mutationPending;
  const birthdayConfigActionDisabled = birthdayConfigLoading || Boolean(birthdayConfigLoadError) || !birthdayConfigLoaded || mutationPending;
  const localCouponOpsStats = useMemo(() => {
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    return coupons.reduce((stats, coupon) => {
      const isActive = coupon.status === 'ACTIVE';
      if (isActive) stats.active += 1;
      if (coupon.scope === 'PUBLIC' && isActive) stats.publicActive += 1;
      if (coupon.endAt) {
        const endAt = new Date(coupon.endAt).getTime();
        if (Number.isFinite(endAt) && endAt >= now && endAt - now <= sevenDaysMs) {
          stats.expiringSoon += 1;
        }
      }
      if (coupon.totalQuantity) {
        const remaining = Math.max(0, coupon.totalQuantity - (coupon.claimedQuantity || 0));
        if (remaining > 0 && remaining <= 10) stats.lowRemaining += 1;
      }
      return stats;
    }, { active: 0, publicActive: 0, expiringSoon: 0, lowRemaining: 0 });
  }, [coupons]);
  const couponOpsStats = useMemo(() => couponSummary ? {
    active: couponSummary.activeCoupons,
    publicActive: couponSummary.publicActiveCoupons,
    expiringSoon: couponSummary.expiringSoonCoupons,
    lowRemaining: couponSummary.lowRemainingCoupons,
  } : localCouponOpsStats, [couponSummary, localCouponOpsStats]);
  const grantMaxUsers = Math.max(1, couponSummary?.maxGrantUsers || 100);
  const couponNameMaxChars = Math.max(1, couponSummary?.nameMaxChars || 120);
  const couponDescriptionMaxChars = Math.max(1, couponSummary?.descriptionMaxChars || 1000);
  const totalQuantityMax = Math.max(1, couponSummary?.totalQuantityMax || 100000);
  const couponDiscountPercent = (coupon: Pick<Coupon, 'discountPercent'>) => {
    const payablePercent = getCouponPayablePercent(coupon);
    return Math.max(0, 100 - payablePercent);
  };
  const formatCouponType = useCallback((type?: string) => {
    const rawType = String(type || '').trim();
    const normalizedType = rawType.toUpperCase();
    if (normalizedType === 'FULL_REDUCTION') return t('pages.coupons.fullReduction');
    if (normalizedType === 'DISCOUNT') return t('pages.coupons.discount');
    return rawType || '-';
  }, [t]);
  const formatCouponScope = useCallback((scope?: string) => {
    const rawScope = String(scope || '').trim();
    const normalizedScope = rawScope.toUpperCase();
    if (normalizedScope === 'PUBLIC') return t('pages.adminCoupons.publicClaim');
    if (normalizedScope === 'ASSIGNED') return t('pages.adminCoupons.adminAssigned');
    if (normalizedScope === 'PRIVATE') return t('pages.adminCoupons.privateScope');
    return rawScope || '-';
  }, [t]);
  const formatCouponStatus = useCallback((status?: string) => {
    const rawStatus = String(status || '').trim();
    const normalizedStatus = (rawStatus || 'ACTIVE').toUpperCase();
    if (normalizedStatus === 'ACTIVE' || normalizedStatus === 'INACTIVE') {
      return t(`status.${normalizedStatus}`);
    }
    return rawStatus || '-';
  }, [t]);
  const summaryCheckedAt = useMemo(() => {
    if (!couponSummary?.checkedAt) return null;
    const checkedAt = dayjs(couponSummary.checkedAt);
    return checkedAt.isValid() ? checkedAt.format('YYYY-MM-DD HH:mm') : couponSummary.checkedAt;
  }, [couponSummary]);
  const couponPageLabel = t('pages.adminCoupons.title');
  const allFilterLabel = t('common.all');
  const getCouponLabel = useCallback((coupon?: Pick<Coupon, 'id' | 'name'> | null) => {
    if (!coupon) return t('pages.adminCoupons.grantCoupon');
    return coupon.name || `${t('pages.adminCoupons.name')} #${coupon.id}`;
  }, [t]);
  const createCouponLabel = `${t('pages.adminCoupons.createCoupon')}: ${couponPageLabel}`;
  const couponEditorLabel = editingCoupon
    ? `${t('pages.adminCoupons.editCoupon')}: ${getCouponLabel(editingCoupon)}`
    : createCouponLabel;
  const grantCouponLabel = grantCoupon
    ? `${t('pages.adminCoupons.grantCoupon')}: ${getCouponLabel(grantCoupon)}`
    : t('pages.adminCoupons.grantCoupon');
  const birthdayConfigLabel = `${couponPageLabel}: ${t('pages.adminCoupons.birthdayConfigTitle')}`;
  const runBirthdayCouponsLabel = `${t('pages.adminCoupons.runPetBirthdayCoupons')}: ${birthdayConfigLabel}`;
  const saveBirthdayConfigLabel = `${t('common.save')}: ${birthdayConfigLabel}`;
  const birthdayConfigConfirmDescription = [
    `${t('pages.adminCoupons.birthdayEnabledLabel')}: ${birthdayConfigEnabled ? t('pages.adminCoupons.birthdayEnabled') : t('pages.adminCoupons.birthdayDisabled')}`,
    `${t('pages.adminCoupons.type')}: ${birthdayCouponType ? formatCouponType(birthdayCouponType) : '-'}`,
    `${t('pages.adminCoupons.minimumSpend')}: ${formatOptionalBaseMxn(birthdayThresholdAmount, true)}`,
    birthdayCouponType === 'DISCOUNT'
      ? `${t('pages.adminCoupons.discountPayablePercent')}: ${birthdayDiscountPercent || '-'}% / ${t('pages.adminCoupons.maxDiscountLabel')}: ${formatOptionalBaseMxn(birthdayMaxDiscountAmount)}`
      : `${t('pages.adminCoupons.reductionAmount')}: ${formatOptionalBaseMxn(birthdayReductionAmount)}`,
    `${t('pages.adminCoupons.birthdayValidDays')}: ${birthdayValidDays || '-'}`,
    `${t('pages.adminCoupons.birthdayMaxPerUser')}: ${birthdayMaxBenefitsPerUser ?? '-'}`,
    `${t('pages.adminCoupons.birthdayQuantityPerCoupon')}: ${birthdayQuantityPerCoupon ?? '-'}`,
  ].join(' · ');
  const couponSearchLabel = `${t('common.search')}: ${couponPageLabel}`;
  const couponStatusFilterLabel = `${couponPageLabel}: ${t('pages.adminCoupons.status')} ${statusFilter ? formatCouponStatus(statusFilter) : allFilterLabel}`;
  const couponScopeFilterLabel = `${couponPageLabel}: ${t('pages.adminCoupons.scope')} ${scopeFilter ? formatCouponScope(scopeFilter) : allFilterLabel}`;
  const couponInsightLabels = {
    active: `${couponPageLabel}: ${t('pages.adminCoupons.filterActive')} ${couponOpsStats.active}`,
    publicActive: `${couponPageLabel}: ${t('pages.adminCoupons.filterPublicActive')} ${couponOpsStats.publicActive}`,
    expiringSoon: `${couponPageLabel}: ${t('pages.adminCoupons.filterExpiringSoon')} ${couponOpsStats.expiringSoon}`,
    lowRemaining: `${couponPageLabel}: ${t('pages.adminCoupons.filterLowRemaining')} ${couponOpsStats.lowRemaining}`,
  };
  const displayedCoupons = useMemo(() => {
    if (insightFilter === 'expiringSoon') {
      const now = Date.now();
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      return coupons.filter((coupon) => {
        if (!coupon.endAt) return false;
        const endTs = new Date(coupon.endAt).getTime();
        return Number.isFinite(endTs) && endTs >= now && endTs - now <= sevenDaysMs;
      });
    }
    if (insightFilter === 'lowRemaining') {
      return coupons.filter((coupon) => {
        if (!coupon.totalQuantity) return false;
        const remaining = Math.max(0, coupon.totalQuantity - (coupon.claimedQuantity || 0));
        return remaining > 0 && remaining <= 10;
      });
    }
    return coupons;
  }, [coupons, insightFilter]);

  const toggleInsightFilter = (nextFilter: Exclude<CouponInsightFilter, null>) => {
    if (insightFilter === nextFilter) {
      setInsightFilter(null);
      if (nextFilter === 'active') {
        setStatusFilter(undefined);
      } else if (nextFilter === 'publicActive') {
        setStatusFilter(undefined);
        setScopeFilter(undefined);
      }
      return;
    }
    setInsightFilter(nextFilter);
    if (nextFilter === 'active') {
      setStatusFilter('ACTIVE');
      setScopeFilter(undefined);
    } else if (nextFilter === 'publicActive') {
      setStatusFilter('ACTIVE');
      setScopeFilter('PUBLIC');
    } else {
      setStatusFilter(undefined);
      setScopeFilter(undefined);
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (userSearchTimerRef.current) {
        clearTimeout(userSearchTimerRef.current);
        userSearchTimerRef.current = null;
      }
      if (productSearchTimerRef.current) {
        clearTimeout(productSearchTimerRef.current);
        productSearchTimerRef.current = null;
      }
      if (copyCodeTimerRef.current) {
        clearTimeout(copyCodeTimerRef.current);
        copyCodeTimerRef.current = null;
      }
      couponLoadSeqRef.current += 1;
      userLookupSeqRef.current += 1;
      scopeProductLookupSeqRef.current += 1;
      birthdayConfigSeqRef.current += 1;
      couponLoadAbortRef.current?.abort();
      userLookupAbortRef.current?.abort();
      scopeProductLookupAbortRef.current?.abort();
      birthdayConfigAbortRef.current?.abort();
      mutationAbortRef.current?.abort();
      mutationAbortRef.current = null;
      mutationRef.current = false;
      grantPreparingRef.current = false;
    };
  }, []);

  const beginMutation = useCallback((): ApiRequestOptions | null => {
    if (!mountedRef.current || mutationRef.current) return null;
    mutationRef.current = true;
    const abortController = new AbortController();
    mutationAbortRef.current = abortController;
    setMutationPending(true);
    return { signal: abortController.signal };
  }, []);

  const finishMutation = useCallback((options: ApiRequestOptions) => {
    mutationRef.current = false;
    if (mutationAbortRef.current?.signal === options.signal) mutationAbortRef.current = null;
    if (mountedRef.current) setMutationPending(false);
  }, []);

  const loadCoupons = useCallback(async (page = 1, size = pageSizeRef.current, isDisposed?: () => boolean) => {
    const requestSeq = couponLoadSeqRef.current + 1;
    couponLoadSeqRef.current = requestSeq;
    couponLoadAbortRef.current?.abort();
    const abortController = new AbortController();
    couponLoadAbortRef.current = abortController;
    const canUpdate = () => mountedRef.current && !isDisposed?.()
      && couponLoadSeqRef.current === requestSeq && !abortController.signal.aborted;
    if (!canUpdate()) return;
    setLoading(true);
    try {
      const res = await adminApi.getCoupons({
        keyword: debouncedKeyword || undefined,
        status: statusFilter,
        scope: scopeFilter,
        page,
        size,
      }, { signal: abortController.signal });
      if (!canUpdate()) return;
      setCouponLoadError(null);
      setCoupons(res.data.items);
      setSelectedCouponKeys([]);
      pageSizeRef.current = res.data.size || size;
      setPageState({
        page: res.data.page,
        size: pageSizeRef.current,
        total: res.data.total,
        totalPages: res.data.totalPages,
      });
      setCouponSummary(res.data.summary ?? null);
      setCouponSnapshotLoaded(true);
    } catch (error: unknown) {
      if (!canUpdate()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminCoupons.loadFailed'), language);
      setCouponLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (couponLoadAbortRef.current === abortController) couponLoadAbortRef.current = null;
      if (canUpdate()) {
        setLoading(false);
      }
    }
  }, [debouncedKeyword, language, scopeFilter, statusFilter, t]);

  const loadUsers = useCallback(async (search?: string, isDisposed?: () => boolean) => {
    const requestSeq = userLookupSeqRef.current + 1;
    userLookupSeqRef.current = requestSeq;
    userLookupAbortRef.current?.abort();
    const abortController = new AbortController();
    userLookupAbortRef.current = abortController;
    const canUpdate = () => mountedRef.current && !isDisposed?.()
      && userLookupSeqRef.current === requestSeq && !abortController.signal.aborted;
    if (!canUpdate()) return;
    setUserLookupLoading(true);
    try {
      const res = await adminApi.getUsersPage({ keyword: search?.trim() || undefined, page: 1, size: 20 }, { signal: abortController.signal });
      if (!canUpdate()) return;
      const fetchedUsers = res.data.items || [];
      setUsers(fetchedUsers);
      if (fetchedUsers.length > 0) {
        setKnownUsersById((prev) => {
          const next = { ...prev };
          fetchedUsers.forEach((user) => {
            next[String(user.id)] = user;
          });
          return next;
        });
      }
    } catch (error) {
      reportNonBlockingError('CouponManagement.loadUsers', error);
      if (canUpdate()) {
        setUsers([]);
      }
    } finally {
      if (userLookupAbortRef.current === abortController) userLookupAbortRef.current = null;
      if (canUpdate()) {
        setUserLookupLoading(false);
      }
    }
  }, []);

  const handleUserSearch = useCallback((value: string) => {
    if (userSearchTimerRef.current) {
      clearTimeout(userSearchTimerRef.current);
    }
    userSearchTimerRef.current = setTimeout(() => loadUsers(value), 300);
  }, [loadUsers]);

  const loadScopeProducts = useCallback(async (search?: string, isDisposed?: () => boolean) => {
    if (typeof adminApi.getProducts !== 'function') return;
    const requestSeq = scopeProductLookupSeqRef.current + 1;
    scopeProductLookupSeqRef.current = requestSeq;
    scopeProductLookupAbortRef.current?.abort();
    const abortController = new AbortController();
    scopeProductLookupAbortRef.current = abortController;
    const canUpdate = () => mountedRef.current && !isDisposed?.()
      && scopeProductLookupSeqRef.current === requestSeq && !abortController.signal.aborted;
    if (!canUpdate()) return;
    setScopeProductLookupLoading(true);
    try {
      const res = await adminApi.getProducts(
        { keyword: search?.trim() || undefined, page: 0, size: 50 },
        { signal: abortController.signal },
      );
      if (!canUpdate()) return;
      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      setScopeProducts(items);
      if (items.length > 0) {
        setKnownScopeProductsById((prev) => {
          const next = { ...prev };
          items.forEach((product) => {
            next[String(product.id)] = product;
          });
          return next;
        });
      }
    } catch (error: unknown) {
      if (!canUpdate()) return;
      reportNonBlockingError('CouponManagement.loadScopeProducts', error);
      setScopeProducts([]);
    } finally {
      if (scopeProductLookupAbortRef.current === abortController) scopeProductLookupAbortRef.current = null;
      if (canUpdate()) {
        setScopeProductLookupLoading(false);
      }
    }
  }, []);

  const handleScopeProductSearch = useCallback((value: string) => {
    if (productSearchTimerRef.current) {
      clearTimeout(productSearchTimerRef.current);
    }
    productSearchTimerRef.current = setTimeout(() => {
      void loadScopeProducts(value);
    }, 300);
  }, [loadScopeProducts]);

  const loadBirthdayConfig = useCallback(async (isDisposed?: () => boolean) => {
    const requestSeq = birthdayConfigSeqRef.current + 1;
    birthdayConfigSeqRef.current = requestSeq;
    birthdayConfigAbortRef.current?.abort();
    const abortController = new AbortController();
    birthdayConfigAbortRef.current = abortController;
    const canUpdate = () => mountedRef.current && !isDisposed?.()
      && birthdayConfigSeqRef.current === requestSeq && !abortController.signal.aborted;
    if (!canUpdate()) return;
    setBirthdayConfigLoading(true);
    try {
      const res = await adminApi.getPetBirthdayCouponConfig({ signal: abortController.signal });
      if (!canUpdate()) return;
      setBirthdayConfigLoadError(null);
      setBirthdayConfig(res.data);
      birthdayConfigForm.setFieldsValue(res.data);
      setBirthdayConfigLoaded(true);
    } catch (error: unknown) {
      if (!canUpdate()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminCoupons.birthdayConfigLoadFailed'), language);
      setBirthdayConfigLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (birthdayConfigAbortRef.current === abortController) birthdayConfigAbortRef.current = null;
      if (canUpdate()) {
        setBirthdayConfigLoading(false);
      }
    }
  }, [birthdayConfigForm, language, t]);

  useEffect(() => {
    let disposed = false;
    const isDisposed = () => disposed;
    loadCoupons(1, pageSizeRef.current, isDisposed);
    return () => {
      disposed = true;
    };
  }, [loadCoupons]);

  useEffect(() => {
    let disposed = false;
    const isDisposed = () => disposed;
    loadBirthdayConfig(isDisposed);
    return () => {
      disposed = true;
    };
  }, [loadBirthdayConfig]);

  useEffect(() => {
    if (!modalVisible) return;
    form.resetFields();
    if (editingCoupon) {
      form.setFieldsValue({
        ...editingCoupon,
        applicableScope: editingCoupon.applicableScope || 'ALL',
        applicableCategoryIds: Array.isArray(editingCoupon.applicableCategoryIds)
          ? editingCoupon.applicableCategoryIds.map((id) => String(id))
          : [],
        applicableProductIds: Array.isArray(editingCoupon.applicableProductIds)
          ? editingCoupon.applicableProductIds.map((id) => String(id))
          : [],
        maxClaimsPerUser: editingCoupon.maxClaimsPerUser ?? 1,
        validRange: editingCoupon.startAt || editingCoupon.endAt
          ? [editingCoupon.startAt ? dayjs(editingCoupon.startAt) : null, editingCoupon.endAt ? dayjs(editingCoupon.endAt) : null]
          : undefined,
      });
    } else if (clonedCouponDraft) {
      const { id: _omittedId, code: _omittedCode, claimedQuantity: _omittedClaimed, ...cloneSource } = clonedCouponDraft;
      void _omittedId;
      void _omittedCode;
      void _omittedClaimed;
      form.setFieldsValue({
        ...cloneSource,
        code: '',
        applicableScope: clonedCouponDraft.applicableScope || 'ALL',
        applicableCategoryIds: Array.isArray(clonedCouponDraft.applicableCategoryIds)
          ? clonedCouponDraft.applicableCategoryIds.map((id) => String(id))
          : [],
        applicableProductIds: Array.isArray(clonedCouponDraft.applicableProductIds)
          ? clonedCouponDraft.applicableProductIds.map((id) => String(id))
          : [],
        maxClaimsPerUser: clonedCouponDraft.maxClaimsPerUser ?? 1,
        validRange: clonedCouponDraft.startAt || clonedCouponDraft.endAt
          ? [clonedCouponDraft.startAt ? dayjs(clonedCouponDraft.startAt) : null, clonedCouponDraft.endAt ? dayjs(clonedCouponDraft.endAt) : null]
          : undefined,
      });
    } else {
      form.setFieldsValue({
        couponType: 'FULL_REDUCTION',
        scope: 'PUBLIC',
        status: 'ACTIVE',
        thresholdAmount: 0,
        reductionAmount: 0,
        applicableScope: 'ALL',
        applicableCategoryIds: [],
        applicableProductIds: [],
        maxClaimsPerUser: 1,
      });
    }
  }, [clonedCouponDraft, editingCoupon, form, modalVisible]);

  useEffect(() => {
    if (!modalVisible) return;
    let disposed = false;
    let abortController: AbortController | null = null;
    if (watchedApplicableScope === 'CATEGORY' && scopeCategories.length === 0 && typeof adminApi.getProductCategories === 'function') {
      const controller = new AbortController();
      abortController = controller;
      setScopeOptionsLoading(true);
      adminApi.getProductCategories({ signal: controller.signal })
        .then((res) => {
          if (disposed || controller.signal.aborted) return;
          setScopeCategories(Array.isArray(res.data) ? res.data : []);
        })
        .catch((error: unknown) => {
          if (disposed || controller.signal.aborted) return;
          reportNonBlockingError('CouponManagement.loadScopeCategories', error);
        })
        .finally(() => {
          if (!disposed) setScopeOptionsLoading(false);
        });
    } else if (watchedApplicableScope === 'PRODUCT' && scopeProducts.length === 0 && typeof adminApi.getProducts === 'function') {
      void loadScopeProducts(undefined, () => disposed);
    }
    return () => {
      disposed = true;
      abortController?.abort();
    };
  }, [loadScopeProducts, modalVisible, scopeCategories.length, scopeProducts.length, watchedApplicableScope]);

  const discountPreviewInfo = useMemo(() => {
    const threshold = Math.max(0, Number(watchedThresholdAmount) || 0);
    const sampleOrderAmount = Math.max(500, Math.ceil(threshold / 100) * 100 || 500);
    if (couponType === 'DISCOUNT') {
      const payablePercent = Number(watchedDiscountPercent);
      if (!Number.isFinite(payablePercent) || payablePercent < 1 || payablePercent > 99) return null;
      const rawSavings = (sampleOrderAmount * (100 - payablePercent)) / 100;
      const maxDiscount = Number(watchedMaxDiscountAmount);
      const savings = Number.isFinite(maxDiscount) && maxDiscount > 0
        ? Math.min(rawSavings, maxDiscount)
        : rawSavings;
      return { orderAmount: sampleOrderAmount, savings: Math.round(savings * 100) / 100 };
    }
    const reduction = Number(watchedReductionAmount);
    if (!Number.isFinite(reduction) || reduction <= 0) return null;
    const savings = Math.min(sampleOrderAmount, reduction);
    return { orderAmount: sampleOrderAmount, savings: Math.round(savings * 100) / 100 };
  }, [couponType, watchedDiscountPercent, watchedMaxDiscountAmount, watchedReductionAmount, watchedThresholdAmount]);

  const scopeCategoryOptions = useMemo(
    () => scopeCategories.map((category) => ({ value: String(category.id), label: `${category.name} (#${category.id})` })),
    [scopeCategories],
  );

  const scopeProductOptions = useMemo(() => {
    const optionMap = new Map<string, { value: string; label: string }>();
    scopeProducts.forEach((product) => {
      const key = String(product.id);
      optionMap.set(key, { value: key, label: `${product.name} (#${product.id})` });
    });
    (selectedApplicableProductIds || []).forEach((selectedId) => {
      const key = String(selectedId);
      if (!optionMap.has(key)) {
        const cachedProduct = knownScopeProductsById[key];
        optionMap.set(key, {
          value: key,
          label: cachedProduct ? `${cachedProduct.name} (#${cachedProduct.id})` : `#${key}`,
        });
      }
    });
    return Array.from(optionMap.values());
  }, [knownScopeProductsById, scopeProducts, selectedApplicableProductIds]);

  const openCreate = () => {
    if (!canWriteCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    setEditingCoupon(null);
    setClonedCouponDraft(null);
    setModalVisible(true);
  };

  const openEdit = (coupon: Coupon) => {
    if (!canWriteCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    setClonedCouponDraft(null);
    setEditingCoupon(coupon);
    setModalVisible(true);
  };

  const openClone = (coupon: Coupon) => {
    if (!canWriteCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    setEditingCoupon(null);
    setClonedCouponDraft(coupon);
    setModalVisible(true);
    message.info(t('pages.adminCoupons.cloneCouponLoaded'));
  };

  const submitCoupon = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    const requestOptions = beginMutation();
    if (!requestOptions) return;
    try {
      const values = await form.validateFields();
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      setCouponSubmitting(true);
      const normalizedPromoCode = typeof values.code === 'string' ? values.code.trim().toUpperCase() : '';
      const normalizedApplicableScope = ['ALL', 'CATEGORY', 'PRODUCT'].includes(String(values.applicableScope || '').toUpperCase())
        ? String(values.applicableScope).toUpperCase() as 'ALL' | 'CATEGORY' | 'PRODUCT'
        : 'ALL';
      const normalizedCategoryIds = normalizedApplicableScope === 'CATEGORY'
        ? toPositiveNumberList(values.applicableCategoryIds)
        : null;
      const normalizedProductIds = normalizedApplicableScope === 'PRODUCT'
        ? toPositiveNumberList(values.applicableProductIds)
        : null;
      const normalizedMaxClaims = Math.max(1, Math.min(100, Math.floor(Number(values.maxClaimsPerUser || 1))));
      const payload = {
        ...values,
        code: normalizedPromoCode || null,
        applicableScope: normalizedApplicableScope,
        applicableCategoryIds: normalizedCategoryIds,
        applicableProductIds: normalizedProductIds,
        maxClaimsPerUser: normalizedMaxClaims,
        startAt: values.validRange?.[0] ? values.validRange[0].format('YYYY-MM-DDTHH:mm:ss') : null,
        endAt: values.validRange?.[1] ? values.validRange[1].format('YYYY-MM-DDTHH:mm:ss') : null,
      };
      delete payload.validRange;
      if (payload.couponType === 'FULL_REDUCTION') {
        payload.discountPercent = null;
        payload.maxDiscountAmount = null;
      } else {
        payload.reductionAmount = null;
      }
      if (editingCoupon) {
        await adminApi.updateCoupon(editingCoupon.id, payload, requestOptions);
        if (!mountedRef.current || requestOptions.signal?.aborted) return;
        message.success(t('pages.adminCoupons.updated'));
      } else {
        await adminApi.createCoupon(payload, requestOptions);
        if (!mountedRef.current || requestOptions.signal?.aborted) return;
        message.success(t('pages.adminCoupons.created'));
      }
      setModalVisible(false);
      setEditingCoupon(null);
      setClonedCouponDraft(null);
      form.resetFields();
      await loadCoupons(editingCoupon ? pageState.page : 1, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      if (isFormValidationError(error)) return;
      message.error(getApiErrorMessage(error, t('messages.operationFailed'), language));
    } finally {
      if (mountedRef.current) setCouponSubmitting(false);
      finishMutation(requestOptions);
    }
  };

  const deleteCoupon = async (id: number) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canDeleteCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    const requestOptions = beginMutation();
    if (!requestOptions) return;
    try {
      await adminApi.deleteCoupon(id, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.success(t('pages.adminCoupons.deleted'));
      await loadCoupons(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.error(getApiErrorMessage(error, t('pages.adminCoupons.deleteFailed'), language));
    } finally {
      finishMutation(requestOptions);
    }
  };

  const toggleCouponStatus = async (coupon: Coupon) => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canWriteCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    const nextStatus = String(coupon.status || 'ACTIVE').trim().toUpperCase() === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const requestOptions = beginMutation();
    if (!requestOptions) return;
    setStatusToggleId(coupon.id);
    try {
      await adminApi.updateCouponStatus(coupon.id, nextStatus, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.success(t('pages.adminCoupons.statusUpdated'));
      await loadCoupons(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.error(getApiErrorMessage(error, t('pages.adminCoupons.statusUpdateFailed'), language));
    } finally {
      if (mountedRef.current) setStatusToggleId(null);
      finishMutation(requestOptions);
    }
  };

  const handleBatchCouponStatus = async (status: 'ACTIVE' | 'INACTIVE') => {
    const ids = selectedCouponKeys
      .map((item) => Number(item))
      .filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!mountedRef.current || mutationRef.current || ids.length === 0 || typeof adminApi?.batchUpdateCouponStatus !== 'function') return;
    if (!canWriteCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    const requestOptions = beginMutation();
    if (!requestOptions) return;
    setBatchStatusUpdating(status);
    try {
      const response = await adminApi.batchUpdateCouponStatus(ids, status, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      const updated = Number(response?.data?.updated ?? ids.length);
      const requested = Number(response?.data?.requested ?? ids.length);
      message.success(t('pages.adminCoupons.batchStatusResult', { updated, requested }));
      setSelectedCouponKeys([]);
      await loadCoupons(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.error(getApiErrorMessage(error, t('pages.adminCoupons.statusUpdateFailed'), language));
    } finally {
      if (mountedRef.current) setBatchStatusUpdating(null);
      finishMutation(requestOptions);
    }
  };

  const copyPromoCode = async (couponId: number, code: string) => {
    if (!code) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      if (!mountedRef.current) return;
      setCopiedCodeId(couponId);
      if (copyCodeTimerRef.current) {
        clearTimeout(copyCodeTimerRef.current);
      }
      copyCodeTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          setCopiedCodeId((current) => (current === couponId ? null : current));
        }
      }, 1800);
    } catch (error: unknown) {
      reportNonBlockingError('CouponManagement.copyPromoCode', error);
      if (mountedRef.current) {
        message.error(t('pages.adminCoupons.codeCopyFailed'));
      }
    }
  };

  const openGrant = (coupon: Coupon) => {
    if (!canGrantCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    setGrantCoupon(coupon);
    grantForm.resetFields();
    setGrantVisible(true);
    if (users.length === 0) {
      void loadUsers();
    }
  };

  const submitGrant = async () => {
    if (!mountedRef.current || grantPreparingRef.current || mutationRef.current || !grantCoupon) return;
    if (!canGrantCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (couponMutationDisabled) {
      message.warning(couponLoadError || (loading ? t('common.loading') : t('pages.adminCoupons.loadFailed')));
      return;
    }
    grantPreparingRef.current = true;
    try {
      const values = await grantForm.validateFields();
      if (!mountedRef.current) return;
      const selectedUserIds = (values.userIds as Array<string | number>)
        .map((item) => Number(item))
        .filter((item) => Number.isFinite(item) && item > 0);
      setGrantConfirmMeta({
        title: t('pages.adminCoupons.grantConfirm', { name: getCouponLabel(grantCoupon), count: selectedUserIds.length }),
        actionLabel: `${t('pages.adminCoupons.grant')}: ${getCouponLabel(grantCoupon)} - ${selectedUserIds.length}`,
        cancelLabel: `${t('common.cancel')}: ${getCouponLabel(grantCoupon)}`,
        userIds: selectedUserIds,
      });
      setGrantConfirmOpen(true);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      if (!isFormValidationError(error)) {
        message.error(getApiErrorMessage(error, t('pages.adminCoupons.grantFailed'), language));
      }
    } finally {
      grantPreparingRef.current = false;
    }
  };

  const closeGrantConfirm = () => {
    if (grantSubmitting) return;
    setGrantConfirmOpen(false);
    setGrantConfirmMeta(null);
  };

  const confirmGrant = async () => {
    if (!mountedRef.current || mutationRef.current || !grantCoupon || !grantConfirmMeta) return;
    const requestOptions = beginMutation();
    if (!requestOptions) return;
    setGrantSubmitting(true);
    try {
      const res = await adminApi.grantCoupon(grantCoupon.id, grantConfirmMeta.userIds, grantMaxUsers, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.success(t('pages.adminCoupons.granted', { count: res.data.granted }));
      setGrantConfirmOpen(false);
      setGrantConfirmMeta(null);
      setGrantVisible(false);
      setGrantCoupon(null);
      grantForm.resetFields();
      await loadCoupons(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.error(getApiErrorMessage(error, t('pages.adminCoupons.grantFailed'), language));
    } finally {
      if (mountedRef.current) setGrantSubmitting(false);
      finishMutation(requestOptions);
    }
  };

  const runPetBirthdayCoupons = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canRunBirthdayCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (birthdayConfigActionDisabled) {
      message.warning(birthdayConfigLoadError || (birthdayConfigLoading ? t('common.loading') : t('pages.adminCoupons.birthdayConfigLoadFailed')));
      return;
    }
    const requestOptions = beginMutation();
    if (!requestOptions) return;
    setBirthdayCouponLoading(true);
    try {
      const res = await adminApi.runPetBirthdayCoupons(requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.success(t('pages.adminCoupons.petBirthdayGranted', { count: res.data.granted }));
      await loadCoupons(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      message.error(getApiErrorMessage(error, t('pages.adminCoupons.petBirthdayFailed'), language));
    } finally {
      if (mountedRef.current) setBirthdayCouponLoading(false);
      finishMutation(requestOptions);
    }
  };

  const closeCouponModal = () => {
    if (couponSubmitting || mutationRef.current) return;
    setModalVisible(false);
    setEditingCoupon(null);
    setClonedCouponDraft(null);
    form.resetFields();
  };

  const closeGrantModal = () => {
    if (grantSubmitting || grantPreparingRef.current || mutationRef.current) return;
    setGrantVisible(false);
    setGrantCoupon(null);
    grantForm.resetFields();
  };

  const saveBirthdayConfig = async () => {
    if (!mountedRef.current || mutationRef.current) return;
    if (!canConfigureBirthdayCoupons) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (birthdayConfigActionDisabled) {
      message.warning(birthdayConfigLoadError || (birthdayConfigLoading ? t('common.loading') : t('pages.adminCoupons.birthdayConfigLoadFailed')));
      return;
    }
    const requestOptions = beginMutation();
    if (!requestOptions) return;
    try {
      const values = await birthdayConfigForm.validateFields();
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      setBirthdayConfigSaving(true);
      const payload = {
        ...values,
        enabled: Boolean(values.enabled),
        totalQuantityPerCoupon: values.totalQuantityPerCoupon || null,
        maxDiscountAmount: values.maxDiscountAmount || null,
      };
      if (payload.couponType === 'FULL_REDUCTION') {
        payload.discountPercent = null;
        payload.maxDiscountAmount = null;
      } else {
        payload.reductionAmount = null;
      }
      const res = await adminApi.updatePetBirthdayCouponConfig(payload, requestOptions);
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      setBirthdayConfigLoadError(null);
      setBirthdayConfig(res.data);
      birthdayConfigForm.setFieldsValue(res.data);
      setBirthdayConfigLoaded(true);
      message.success(t('pages.adminCoupons.birthdayConfigSaved'));
    } catch (error: unknown) {
      if (!mountedRef.current || requestOptions.signal?.aborted) return;
      if (isFormValidationError(error)) return;
      message.error(getApiErrorMessage(error, t('pages.adminCoupons.birthdayConfigSaveFailed'), language));
    } finally {
      if (mountedRef.current) setBirthdayConfigSaving(false);
      finishMutation(requestOptions);
    }
  };

  const grantUserOptions = useMemo(() => {
    const optionMap = new Map<string, { value: string; label: string }>();
    users.forEach((user) => {
      const key = String(user.id);
      optionMap.set(key, { value: key, label: `${user.username} (#${user.id})` });
    });
    (selectedGrantUserIds || []).forEach((selectedId) => {
      const key = String(selectedId);
      if (!optionMap.has(key)) {
        const cachedUser = knownUsersById[key];
        optionMap.set(key, {
          value: key,
          label: cachedUser ? `${cachedUser.username} (#${cachedUser.id})` : `#${key}`,
        });
      }
    });
    return Array.from(optionMap.values());
  }, [knownUsersById, selectedGrantUserIds, users]);

  const formatCouponDateTime = (value?: string | null) => {
    if (!value) return '';
    const parsed = dayjs(value);
    return parsed.isValid() ? parsed.format('YYYY-MM-DD HH:mm') : value;
  };

  const columns = [
    {
      title: t('pages.adminCoupons.name'),
      dataIndex: 'name',
      key: 'name',
      onCell: () => couponTableCell(t('pages.adminCoupons.name')),
    },
    {
      title: t('pages.adminCoupons.promoCode'),
      dataIndex: 'code',
      key: 'code',
      onCell: () => couponTableCell(t('pages.adminCoupons.promoCode')),
      render: (code?: string | null, record?: Coupon) => {
        const normalized = String(code || '').trim().toUpperCase();
        if (!normalized) {
          return <ShopTypography.Text type="secondary">{t('pages.adminCoupons.noPromoCode')}</ShopTypography.Text>;
        }
        const recordId = Number(record?.id || 0);
        return (
          <div className="coupon-management-page__codeCell">
            <ShopTag color="geekblue" className="coupon-management-page__codeTag">{normalized}</ShopTag>
            <InlineCopyButton
              copied={copiedCodeId === recordId}
              label={t('pages.adminCoupons.copyCode')}
              copiedLabel={t('pages.adminCoupons.codeCopied')}
              className="coupon-management-page__copyBtn"
              dataTestAttr={`coupon-copy-${recordId}`}
              onClick={() => { void copyPromoCode(recordId, normalized); }}
            />
          </div>
        );
      },
    },
    {
      title: t('pages.adminCoupons.type'),
      dataIndex: 'couponType',
      key: 'couponType',
      onCell: () => couponTableCell(t('pages.adminCoupons.type')),
      render: (type: string) => {
        const normalizedType = String(type || '').trim().toUpperCase();
        return <ShopTag color={normalizedType === 'FULL_REDUCTION' ? 'volcano' : normalizedType === 'DISCOUNT' ? 'blue' : 'default'}>{formatCouponType(type)}</ShopTag>;
      },
    },
    {
      title: t('pages.adminCoupons.rule'),
      key: 'rule',
      onCell: () => couponTableCell(t('pages.adminCoupons.rule')),
      render: (_: unknown, record: Coupon) => (
        <span className="commerce-atomic">
          {record.couponType === 'FULL_REDUCTION'
            ? `${formatMoney(record.thresholdAmount)} - ${formatMoney(record.reductionAmount)}`
            : t('pages.coupons.discountPayable', { percent: couponDiscountPercent(record) }) + (record.maxDiscountAmount ? `, ${t('pages.coupons.maxDiscount', { amount: formatMoney(record.maxDiscountAmount) })}` : '')}
        </span>
      ),
    },
    {
      title: t('pages.adminCoupons.scope'),
      dataIndex: 'scope',
      key: 'scope',
      onCell: () => couponTableCell(t('pages.adminCoupons.scope')),
      render: (scope: string) => {
        const normalizedScope = String(scope || '').trim().toUpperCase();
        const color = normalizedScope === 'PRIVATE' ? 'purple' : normalizedScope === 'ASSIGNED' ? 'blue' : 'default';
        return <ShopTag color={color}>{formatCouponScope(scope)}</ShopTag>;
      },
    },
    {
      title: t('pages.adminCoupons.status'),
      dataIndex: 'status',
      key: 'status',
      onCell: () => couponTableCell(t('pages.adminCoupons.status')),
      render: (status: string) => {
        const normalizedStatus = String(status || 'ACTIVE').trim().toUpperCase();
        return <ShopTag color={normalizedStatus === 'ACTIVE' ? 'green' : 'default'}>{formatCouponStatus(status)}</ShopTag>;
      },
    },
    {
      title: t('pages.adminCoupons.issued'),
      key: 'issued',
      onCell: () => couponTableCell(t('pages.adminCoupons.issued')),
      render: (_: unknown, record: Coupon) => `${record.claimedQuantity || 0}${record.totalQuantity ? ` / ${record.totalQuantity}` : ''}`,
    },
    {
      title: t('pages.adminCoupons.validTime'),
      key: 'validTime',
      width: 210,
      onCell: () => couponTableCell(t('pages.adminCoupons.validTime')),
      render: (_: unknown, record: Coupon) => {
        const startLabel = formatCouponDateTime(record.startAt);
        const endLabel = formatCouponDateTime(record.endAt);
        if (!startLabel && !endLabel) {
          return <ShopTypography.Text type="secondary">{t('common.unset')}</ShopTypography.Text>;
        }
        const now = Date.now();
        const endTs = record.endAt ? new Date(record.endAt).getTime() : NaN;
        const isExpired = Number.isFinite(endTs) && endTs < now;
        const isExpiringSoon = !isExpired && Number.isFinite(endTs) && endTs - now <= 7 * 24 * 60 * 60 * 1000;
        return (
          <ShopSpace direction="vertical" size={2} className="coupon-management-page__validityCell">
            <span className="coupon-management-page__validityDates">
              {startLabel || '-'} – {endLabel || '-'}
            </span>
            {isExpired ? (
              <ShopTag color="red">{t('status.EXPIRED')}</ShopTag>
            ) : isExpiringSoon ? (
              <ShopTag color="orange">{t('pages.adminCoupons.expiringSoonCoupons')}</ShopTag>
            ) : null}
          </ShopSpace>
        );
      },
    },
    {
      title: t('common.actions'),
      key: 'actions',
      onCell: () => couponTableCell(t('common.actions')),
      render: (_: unknown, record: Coupon) => {
        const couponName = getCouponLabel(record);
        const normalizedStatus = String(record.status || 'ACTIVE').trim().toUpperCase();
        const isCouponActive = normalizedStatus === 'ACTIVE';
        const toggleLabel = `${isCouponActive ? t('pages.adminCoupons.pauseCoupon') : t('pages.adminCoupons.activateCoupon')}: ${couponName}`;
        const grantActionLabel = `${t('pages.adminCoupons.grant')}: ${couponName}`;
        const cloneActionLabel = `${t('pages.adminCoupons.cloneCoupon')}: ${couponName}`;
        const editActionLabel = `${t('common.edit')}: ${couponName}`;
        const deleteActionLabel = `${t('common.delete')}: ${couponName}`;
        return (
          <ShopSpace wrap>
            {canGrantCoupons ? <ShopButton size="small" icon={<ShopIcon path={SI.send}  />} disabled={couponMutationDisabled} aria-label={grantActionLabel} title={grantActionLabel} onClick={() => openGrant(record)}>{t('pages.adminCoupons.grant')}</ShopButton> : null}
            {canWriteCoupons ? (
              isCouponActive ? (
                <ShopPopconfirm
                  rootClassName="shop-mobile-popup-layer"
                  title={t('pages.adminCoupons.pauseConfirm')}
                  description={couponName}
                  onConfirm={() => toggleCouponStatus(record)}
                  disabled={couponMutationDisabled}
                  okText={t('common.confirm')}
                  cancelText={t('common.cancel')}
                  okButtonProps={{ disabled: couponMutationDisabled, 'aria-label': toggleLabel, title: toggleLabel }}
                  cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${couponName}`, title: `${t('common.cancel')}: ${couponName}` }}
                >
                  <ShopButton size="small" icon={<ShopIcon path={SI.pause} />} loading={statusToggleId === record.id} disabled={couponMutationDisabled} aria-label={toggleLabel} title={toggleLabel}>
                    {t('pages.adminCoupons.pauseCoupon')}
                  </ShopButton>
                </ShopPopconfirm>
              ) : (
                <ShopButton size="small" icon={<ShopIcon path={SI.play} />} loading={statusToggleId === record.id} disabled={couponMutationDisabled} aria-label={toggleLabel} title={toggleLabel} onClick={() => { void toggleCouponStatus(record); }}>
                  {t('pages.adminCoupons.activateCoupon')}
                </ShopButton>
              )
            ) : null}
            {canWriteCoupons ? <ShopButton size="small" icon={<CopyOutlined />} disabled={couponMutationDisabled} aria-label={cloneActionLabel} title={cloneActionLabel} onClick={() => openClone(record)}>{t('pages.adminCoupons.cloneCoupon')}</ShopButton> : null}
            {canWriteCoupons ? <ShopButton size="small" icon={<EditOutlined />} disabled={couponMutationDisabled} aria-label={editActionLabel} title={editActionLabel} onClick={() => openEdit(record)}>{t('common.edit')}</ShopButton> : null}
            {canDeleteCoupons ? (
              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                title={t('pages.adminCoupons.deleteConfirm')}
                description={couponName}
                onConfirm={() => deleteCoupon(record.id)}
                disabled={couponMutationDisabled}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true, disabled: couponMutationDisabled, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${couponName}`, title: `${t('common.cancel')}: ${couponName}` }}
              >
                <ShopButton size="small" danger icon={<DeleteOutlined />} disabled={couponMutationDisabled} aria-label={deleteActionLabel} title={deleteActionLabel}>{t('common.delete')}</ShopButton>
              </ShopPopconfirm>
            ) : null}
          </ShopSpace>
        );
      },
    },
  ];
  const showInitialCouponLoading = loading && !couponSnapshotLoaded;
  const couponSnapshotUnavailable = Boolean(couponLoadError) && !couponSnapshotLoaded;
  const showInitialBirthdayConfigLoading = birthdayConfigLoading && !birthdayConfigLoaded;
  const birthdayConfigUnavailable = Boolean(birthdayConfigLoadError) && !birthdayConfigLoaded;
  const birthdayConfigStatusLabel = !birthdayConfigLoaded
    ? t('common.unknown')
    : birthdayConfig?.enabled
      ? t('pages.adminCoupons.birthdayEnabled')
      : t('pages.adminCoupons.birthdayDisabled');

  return (
    <div className="coupon-management-page">
      <div className="coupon-management-page__header">
        <Title level={3} className="coupon-management-page__title"><ShopIcon path={SI.gift} className="coupon-management-page__titleIcon" /> {t('pages.adminCoupons.title')}</Title>
        <ShopSpace wrap className="coupon-management-page__actions">
          {canWriteCoupons ? <ShopButton type="primary" icon={<ShopIcon path={SI.plus}  />} disabled={couponMutationDisabled} aria-label={createCouponLabel} title={createCouponLabel} onClick={openCreate}>{t('pages.adminCoupons.createCoupon')}</ShopButton> : null}
        </ShopSpace>
      </div>

      {permissionsError ? (
        <ShopAlert
          className="coupon-management-page__alert"
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          description={permissionsError}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}

      {couponLoadError && couponSnapshotLoaded ? (
        <ShopAlert
          className="coupon-management-page__alert"
          type="warning"
          showIcon
          message={couponLoadError}
          description={t('pages.adminCoupons.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-coupons-stale-recovery="true">
              <ShopButton size="small" type="primary" onClick={() => loadCoupons(pageState.page, pageState.size)} loading={loading}>
                {t('common.retry')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin')}>
                {t('pages.adminDashboard.title')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/orders')}>
                {t('pages.adminDashboard.orders')}
              </ShopButton>
              <ShopButton size="small" onClick={() => navigate('/admin/support')}>
                {t('adminLayout.support')}
              </ShopButton>
            </ShopSpace>
          )}
        />
      ) : null}

      {couponLoadError && !couponSnapshotLoaded ? (
        <div className="coupon-management-page__error" data-admin-coupons-load-recovery="true">
          <PageError
            title={t('pages.adminCoupons.loadFailed')}
            description={couponLoadError}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: () => { void loadCoupons(pageState.page, pageState.size); },
                type: 'primary',
              },
              {
                key: 'dashboard',
                label: t('pages.adminDashboard.title'),
                onClick: () => navigate('/admin'),
                type: 'default',
              },
              {
                key: 'orders',
                label: t('pages.adminDashboard.orders'),
                onClick: () => navigate('/admin/orders'),
                type: 'default',
              },
              {
                key: 'support',
                label: t('adminLayout.support'),
                onClick: () => navigate('/admin/support'),
                type: 'default',
              },
            ]}
          />
        </div>
      ) : null}

      {showInitialCouponLoading ? (
        <ShopCard
          className="coupon-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {!showInitialCouponLoading && !couponSnapshotUnavailable ? (
        <section className="coupon-management-insights">
          <div className="coupon-management-insights__copy">
            <span>{t('pages.adminCoupons.opsEyebrow')}</span>
            <h2>{t('pages.adminCoupons.opsTitle')}</h2>
            <p>{t('pages.adminCoupons.opsSubtitle')}</p>
            {summaryCheckedAt ? (
              <small className="coupon-management-insights__updated">
                {t('pages.adminCoupons.opsCheckedAt', { time: summaryCheckedAt })}
              </small>
            ) : null}
          </div>
          <div className="coupon-management-insights__cards">
            {([
              {
                key: 'active' as const,
                icon: <ThunderboltOutlined />,
                count: couponOpsStats.active,
                label: t('pages.adminCoupons.filterActive'),
                ariaLabel: couponInsightLabels.active,
              },
              {
                key: 'publicActive' as const,
                icon: <ShopIcon path={SI.gift}  />,
                count: couponOpsStats.publicActive,
                label: t('pages.adminCoupons.filterPublicActive'),
                ariaLabel: couponInsightLabels.publicActive,
              },
              {
                key: 'expiringSoon' as const,
                icon: <ShopIcon path={SI.clock}  />,
                count: couponOpsStats.expiringSoon,
                label: t('pages.adminCoupons.filterExpiringSoon'),
                ariaLabel: couponInsightLabels.expiringSoon,
              },
              {
                key: 'lowRemaining' as const,
                icon: <ShopIcon path={SI.fire} />,
                count: couponOpsStats.lowRemaining,
                label: t('pages.adminCoupons.filterLowRemaining'),
                ariaLabel: couponInsightLabels.lowRemaining,
              },
            ]).map((card) => {
              const isSelected = insightFilter === card.key;
              return (
                <div
                  key={card.key}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  aria-label={card.ariaLabel}
                  title={card.ariaLabel}
                  style={{
                    cursor: 'pointer',
                    ...(isSelected ? { borderColor: '#124734', boxShadow: '0 0 0 2px rgba(18, 71, 52, 0.2)' } : {}),
                  }}
                  onClick={() => toggleInsightFilter(card.key)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      toggleInsightFilter(card.key);
                    }
                  }}
                >
                  {card.icon}
                  <strong>{card.count}</strong>
                  <span>{card.label}</span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {!showInitialCouponLoading && !couponSnapshotUnavailable ? <ShopCard className="coupon-management-page__toolbar">
        <ShopSpace wrap>
          <ShopInput
            allowClear
            prefix={<ShopIcon path={SI.search}  />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={t('common.search')}
            className="coupon-management-page__keywordInput"
            aria-label={couponSearchLabel}
            title={couponSearchLabel}
          />
          <ShopSelect
            allowClear
            value={statusFilter}
            onChange={(value) => {
              setInsightFilter(null);
              setStatusFilter(value || undefined);
            }}
            placeholder={t('pages.adminCoupons.status')}
            className="coupon-management-page__filterSelect" popupClassName="shop-mobile-popup-layer"
            ariaLabel={couponStatusFilterLabel}
            title={couponStatusFilterLabel}
            options={[
              { value: 'ACTIVE', label: t('status.ACTIVE') },
              { value: 'INACTIVE', label: t('status.INACTIVE') },
            ]}
          />
          <ShopSelect
            allowClear
            value={scopeFilter}
            onChange={(value) => {
              setInsightFilter(null);
              setScopeFilter(value || undefined);
            }}
            placeholder={t('pages.adminCoupons.scope')}
            className="coupon-management-page__filterSelect" popupClassName="shop-mobile-popup-layer"
            ariaLabel={couponScopeFilterLabel}
            title={couponScopeFilterLabel}
            options={[
              { value: 'PUBLIC', label: t('pages.adminCoupons.publicClaim') },
              { value: 'ASSIGNED', label: t('pages.adminCoupons.adminAssigned') },
              { value: 'PRIVATE', label: t('pages.adminCoupons.privateScope') },
            ]}
          />
          {canWriteCoupons ? (
            <>
              <ShopPopconfirm
                rootClassName="shop-mobile-popup-layer"
                title={t('pages.adminCoupons.batchEnableConfirm', { count: selectedCouponKeys.length })}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                disabled={couponMutationDisabled || selectedCouponKeys.length === 0 || Boolean(batchStatusUpdating)}
                onConfirm={() => { void handleBatchCouponStatus('ACTIVE'); }}
              >
                <ShopButton
                  size="small"
                  data-testid="coupon-batch-enable"
                  loading={batchStatusUpdating === 'ACTIVE'}
                  disabled={couponMutationDisabled || selectedCouponKeys.length === 0 || Boolean(batchStatusUpdating)}
                >
                  {t('pages.adminCoupons.batchEnable')}
                </ShopButton>
              </ShopPopconfirm>
              <ShopPopconfirm
                rootClassName="shop-mobile-popup-layer"
                title={t('pages.adminCoupons.batchDisableConfirm', { count: selectedCouponKeys.length })}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                okButtonProps={{ danger: true }}
                disabled={couponMutationDisabled || selectedCouponKeys.length === 0 || Boolean(batchStatusUpdating)}
                onConfirm={() => { void handleBatchCouponStatus('INACTIVE'); }}
              >
                <ShopButton
                  size="small"
                  danger
                  data-testid="coupon-batch-disable"
                  loading={batchStatusUpdating === 'INACTIVE'}
                  disabled={couponMutationDisabled || selectedCouponKeys.length === 0 || Boolean(batchStatusUpdating)}
                >
                  {t('pages.adminCoupons.batchDisable')}
                </ShopButton>
              </ShopPopconfirm>
            </>
          ) : null}
        </ShopSpace>
      </ShopCard> : null}

      {!showInitialCouponLoading && !couponSnapshotUnavailable ? <Table
        className="admin-shared-card-table"
        columns={columns}
        dataSource={displayedCoupons}
        rowKey="id"
        rowSelection={canWriteCoupons ? {
          selectedRowKeys: selectedCouponKeys,
          onChange: setSelectedCouponKeys,
        } : undefined}
        loading={loading}
        bordered
        scroll={{ x: 1180 }}
        pagination={{
          current: pageState.page,
          pageSize: pageState.size,
          total: pageState.total,
          pageSizeOptions: [10, 20, 50, 100],
          showSizeChanger: true,
          itemRender: couponPaginationItemRender,
          onChange: (page, size) => loadCoupons(page, size),
        }}
      /> : null}

      <ShopCard
        className="coupon-management-birthday"
        title={
          <ShopSpace>
            <ShopIcon path={SI.gift}  />
            <span>{t('pages.adminCoupons.birthdayConfigTitle')}</span>
            <ShopTag color={birthdayConfigLoaded && birthdayConfig?.enabled ? 'green' : 'default'}>
              {birthdayConfigStatusLabel}
            </ShopTag>
          </ShopSpace>
        }
        extra={
          <ShopSpace wrap>
            <ShopButton
              size="small"
              icon={<ShopIcon path={birthdayConfigExpanded ? SI.arrowUp : SI.arrowDown} />}
              aria-expanded={birthdayConfigExpanded}
              aria-controls="coupon-management-birthday-panel"
              onClick={() => setBirthdayConfigExpanded((prev) => !prev)}
            >
              {birthdayConfigExpanded
                ? t('common.collapse')
                : t('common.expand')}
            </ShopButton>
            {canRunBirthdayCoupons ? (
              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                title={t('pages.adminCoupons.runPetBirthdayCouponsConfirm')}
                onConfirm={runPetBirthdayCoupons}
                disabled={birthdayConfigActionDisabled}
                okButtonProps={{ 'aria-label': runBirthdayCouponsLabel, title: runBirthdayCouponsLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${birthdayConfigLabel}`, title: `${t('common.cancel')}: ${birthdayConfigLabel}` }}
              >
                <ShopButton
                  icon={<ShopIcon path={SI.gift}  />}
                  loading={birthdayCouponLoading}
                  disabled={birthdayConfigActionDisabled}
                  aria-label={runBirthdayCouponsLabel}
                  title={runBirthdayCouponsLabel}
                >
                  {t('pages.adminCoupons.runPetBirthdayCoupons')}
                </ShopButton>
              </ShopPopconfirm>
            ) : null}
            {canConfigureBirthdayCoupons && birthdayConfigExpanded ? (
              <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
                title={saveBirthdayConfigLabel}
                description={birthdayConfigConfirmDescription}
                onConfirm={saveBirthdayConfig}
                disabled={birthdayConfigActionDisabled || birthdayConfigSaving}
                okText={t('common.confirm')}
                cancelText={t('common.cancel')}
                okButtonProps={{ 'aria-label': saveBirthdayConfigLabel, title: saveBirthdayConfigLabel }}
                cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${saveBirthdayConfigLabel}`, title: `${t('common.cancel')}: ${saveBirthdayConfigLabel}` }}
              >
                <ShopButton
                  type="primary"
                  loading={birthdayConfigSaving}
                  disabled={birthdayConfigActionDisabled}
                  aria-label={saveBirthdayConfigLabel}
                  title={saveBirthdayConfigLabel}
                >
                  {t('common.save')}
                </ShopButton>
              </ShopPopconfirm>
            ) : null}
          </ShopSpace>
        }
        loading={showInitialBirthdayConfigLoading}
      >
        <div
          id="coupon-management-birthday-panel"
          className={birthdayConfigExpanded
            ? 'coupon-management-birthday__body'
            : 'coupon-management-birthday__body coupon-management-birthday__body--collapsed'}
        >
        {birthdayConfigLoadError ? (
          <ShopAlert
            className="coupon-management-page__alert"
            type="warning"
            showIcon
            message={birthdayConfigLoadError}
            description={birthdayConfigLoaded ? t('pages.adminCoupons.birthdayConfigStaleWarning') : undefined}
            action={(
              <ShopButton size="small" onClick={() => loadBirthdayConfig()} loading={birthdayConfigLoading}>
                {t('common.retry')}
              </ShopButton>
            )}
          />
        ) : null}

        {birthdayConfigUnavailable ? null : <Form form={birthdayConfigForm} layout="vertical" className="coupon-management-birthday__form">
          <div className="coupon-management-page__formRow">
            <Form.Item name="enabled" label={t('pages.adminCoupons.birthdayEnabledLabel')} valuePropName="checked">
              <ShopSwitch title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayEnabledLabel')}`} />
            </Form.Item>
            <Form.Item name="namePrefix" label={t('pages.adminCoupons.birthdayNamePrefix')} rules={[{ required: true, message: t('pages.adminCoupons.birthdayNamePrefixRequired') }]}>
              <ShopInput aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayNamePrefix')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayNamePrefix')}`} />
            </Form.Item>
          </div>
          <div className="coupon-management-page__formRow">
            <Form.Item name="couponType" label={t('pages.adminCoupons.type')} rules={[{ required: true }]}>
              <ShopSelect
                ariaLabel={`${birthdayConfigLabel}: ${t('pages.adminCoupons.type')} ${birthdayCouponType ? formatCouponType(birthdayCouponType) : ''}`}
                title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.type')}`}
                onChange={() => birthdayConfigForm.validateFields(['reductionAmount', 'discountPercent', 'maxDiscountAmount']).catch(() => undefined)} popupClassName="shop-mobile-popup-layer"
                options={[
                  { value: 'FULL_REDUCTION', label: t('pages.coupons.fullReduction') },
                  { value: 'DISCOUNT', label: t('pages.coupons.discount') },
                ]}
              />
            </Form.Item>
            <Form.Item name="thresholdAmount" label={t('pages.adminCoupons.minimumSpend')} rules={[{ required: true, message: t('pages.adminCoupons.minimumSpendRequired') }]}>
              <ShopInputNumber min={0} precision={2} prefix={BASE_CURRENCY} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.minimumSpend')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.minimumSpend')}`} />
            </Form.Item>
          </div>
          {birthdayCouponType === 'DISCOUNT' ? (
            <>
              <div className="coupon-management-page__formRow">
                <Form.Item name="discountPercent" label={t('pages.adminCoupons.discountPayablePercent')} rules={[{ required: true, message: t('pages.adminCoupons.discountPercentRequired') }]}>
                  <ShopInputNumber min={1} max={99} suffix="%" placeholder={t('pages.adminCoupons.discountPlaceholder')} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.discountPayablePercent')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.discountPayablePercent')}`} />
                </Form.Item>
                <Form.Item name="maxDiscountAmount" label={t('pages.adminCoupons.maxDiscountLabel')}>
                  <ShopInputNumber min={0} precision={2} prefix={BASE_CURRENCY} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.maxDiscountLabel')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.maxDiscountLabel')}`} />
                </Form.Item>
              </div>
              <span className="admin-ops-mxn-hint">{t('pages.adminCoupons.baseMxnInputHint')}</span>
              <div className="coupon-management-page__formRow">
                <Form.Item name="validDays" label={t('pages.adminCoupons.birthdayValidDays')} rules={[{ required: true, message: t('pages.adminCoupons.birthdayValidDaysRequired') }]}>
                  <ShopInputNumber min={1} max={365} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayValidDays')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayValidDays')}`} />
                </Form.Item>
                <Form.Item name="maxBenefitsPerUser" label={t('pages.adminCoupons.birthdayMaxPerUser')} rules={[{ required: true, message: t('pages.adminCoupons.birthdayMaxPerUserRequired') }]}>
                  <ShopInputNumber min={0} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayMaxPerUser')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayMaxPerUser')}`} />
                </Form.Item>
              </div>
              <div className="coupon-management-page__formRow">
                <Form.Item name="totalQuantityPerCoupon" label={t('pages.adminCoupons.birthdayQuantityPerCoupon')} rules={[{ type: 'number', max: totalQuantityMax, message: t('pages.adminCoupons.issueQuantityMax', { count: totalQuantityMax }) }]}>
                  <ShopInputNumber min={1} max={totalQuantityMax} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayQuantityPerCoupon')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayQuantityPerCoupon')}`} />
                </Form.Item>
                <div />
              </div>
            </>
          ) : (
            <>
              <div className="coupon-management-page__formRow">
                <Form.Item name="reductionAmount" label={t('pages.adminCoupons.reductionAmount')} rules={[{ required: true, message: t('pages.adminCoupons.reductionAmountRequired') }]}>
                  <ShopInputNumber min={0.01} precision={2} prefix={BASE_CURRENCY} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.reductionAmount')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.reductionAmount')}`} />
                </Form.Item>
                <Form.Item name="validDays" label={t('pages.adminCoupons.birthdayValidDays')} rules={[{ required: true, message: t('pages.adminCoupons.birthdayValidDaysRequired') }]}>
                  <ShopInputNumber min={1} max={365} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayValidDays')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayValidDays')}`} />
                </Form.Item>
              </div>
              <span className="admin-ops-mxn-hint">{t('pages.adminCoupons.baseMxnInputHint')}</span>
              <div className="coupon-management-page__formRow">
                <Form.Item name="maxBenefitsPerUser" label={t('pages.adminCoupons.birthdayMaxPerUser')} rules={[{ required: true, message: t('pages.adminCoupons.birthdayMaxPerUserRequired') }]}>
                  <ShopInputNumber min={0} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayMaxPerUser')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayMaxPerUser')}`} />
                </Form.Item>
                <Form.Item name="totalQuantityPerCoupon" label={t('pages.adminCoupons.birthdayQuantityPerCoupon')} rules={[{ type: 'number', max: totalQuantityMax, message: t('pages.adminCoupons.issueQuantityMax', { count: totalQuantityMax }) }]}>
                  <ShopInputNumber min={1} max={totalQuantityMax} aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayQuantityPerCoupon')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.birthdayQuantityPerCoupon')}`} />
                </Form.Item>
              </div>
            </>
          )}
          <Form.Item name="description" label={t('pages.adminCoupons.description')} rules={[{ max: couponDescriptionMaxChars, message: t('pages.adminCoupons.descriptionMaxLength', { count: couponDescriptionMaxChars }) }]}>
            <ShopTextArea rows={2} maxLength={couponDescriptionMaxChars} showCount aria-label={`${birthdayConfigLabel}: ${t('pages.adminCoupons.description')}`} title={`${birthdayConfigLabel}: ${t('pages.adminCoupons.description')}`} />
          </Form.Item>
          <ShopTypography.Text type="secondary">
            {t('pages.adminCoupons.birthdayConfigHint')}
          </ShopTypography.Text>
        </Form>}
        </div>
      </ShopCard>

      <ShopModal
        className="profile-mobile-safe-modal coupon-management-page__editorModal"
        title={editingCoupon ? t('pages.adminCoupons.editCoupon') : t('pages.adminCoupons.createCoupon')}
        open={modalVisible}
        onOk={submitCoupon}
        onClose={closeCouponModal}
        confirmLoading={couponSubmitting}
        width={720}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: couponMutationDisabled, 'aria-label': `${t('common.save')}: ${couponEditorLabel}`, title: `${t('common.save')}: ${couponEditorLabel}` }}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${couponEditorLabel}`, title: `${t('common.cancel')}: ${couponEditorLabel}` }}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label={t('pages.adminCoupons.name')} rules={[{ required: true, message: t('pages.adminCoupons.nameRequired') }, { max: couponNameMaxChars, message: t('pages.adminCoupons.nameMaxLength', { count: couponNameMaxChars }) }]}>
            <ShopInput maxLength={couponNameMaxChars} showCount aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.name')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.name')}`} />
          </Form.Item>
          <Form.Item
            name="code"
            label={t('pages.adminCoupons.promoCode')}
            rules={[{ max: 64, message: t('pages.adminCoupons.promoCodeMaxLength', { count: 64 }) }]}
          >
            <ShopInput
              maxLength={64}
              placeholder={t('pages.adminCoupons.promoCodePlaceholder')}
              aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.promoCode')}`}
              title={`${couponEditorLabel}: ${t('pages.adminCoupons.promoCode')}`}
            />
          </Form.Item>
          <Form.Item name="couponType" label={t('pages.adminCoupons.type')} rules={[{ required: true }]}>
            <ShopSelect
              ariaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.type')} ${couponType ? formatCouponType(couponType) : ''}`}
              title={`${couponEditorLabel}: ${t('pages.adminCoupons.type')}`}
              onChange={() => form.validateFields(['reductionAmount', 'discountPercent', 'maxDiscountAmount']).catch(() => undefined)} popupClassName="shop-mobile-popup-layer"
              options={[
                { value: 'FULL_REDUCTION', label: t('pages.coupons.fullReduction') },
                { value: 'DISCOUNT', label: t('pages.coupons.discount') },
              ]}
            />
          </Form.Item>
          <div className="coupon-management-page__formRow">
            <Form.Item name="thresholdAmount" label={t('pages.adminCoupons.minimumSpend')} rules={[{ required: true, message: t('pages.adminCoupons.minimumSpendRequired') }]}>
              <ShopInputNumber min={0} precision={2} prefix={BASE_CURRENCY} aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.minimumSpend')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.minimumSpend')}`} />
            </Form.Item>
            {couponType === 'DISCOUNT' ? (
              <Form.Item name="discountPercent" label={t('pages.adminCoupons.discountPayablePercent')} rules={[{ required: true, message: t('pages.adminCoupons.discountPercentRequired') }]}>
                <ShopInputNumber min={1} max={99} suffix="%" placeholder={t('pages.adminCoupons.discountPlaceholder')} aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.discountPayablePercent')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.discountPayablePercent')}`} />
              </Form.Item>
            ) : (
              <Form.Item name="reductionAmount" label={t('pages.adminCoupons.reductionAmount')} rules={[{ required: true, message: t('pages.adminCoupons.reductionAmountRequired') }]}>
                <ShopInputNumber min={0.01} precision={2} prefix={BASE_CURRENCY} aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.reductionAmount')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.reductionAmount')}`} />
              </Form.Item>
            )}
          </div>
          <div className="coupon-management-page__formRow">
            {couponType === 'DISCOUNT' ? (
              <>
                <Form.Item name="maxDiscountAmount" label={t('pages.adminCoupons.maxDiscountLabel')}>
                  <ShopInputNumber min={0} precision={2} prefix={BASE_CURRENCY} aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.maxDiscountLabel')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.maxDiscountLabel')}`} />
                </Form.Item>
                <Form.Item name="totalQuantity" label={t('pages.adminCoupons.issueQuantity')} rules={[{ type: 'number', max: totalQuantityMax, message: t('pages.adminCoupons.issueQuantityMax', { count: totalQuantityMax }) }]}>
                  <ShopInputNumber min={1} max={totalQuantityMax} aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.issueQuantity')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.issueQuantity')}`} />
                </Form.Item>
              </>
            ) : (
              <>
                <Form.Item name="totalQuantity" label={t('pages.adminCoupons.issueQuantity')} rules={[{ type: 'number', max: totalQuantityMax, message: t('pages.adminCoupons.issueQuantityMax', { count: totalQuantityMax }) }]}>
                  <ShopInputNumber min={1} max={totalQuantityMax} aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.issueQuantity')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.issueQuantity')}`} />
                </Form.Item>
                <div />
              </>
            )}
          </div>
          <span className="admin-ops-mxn-hint">{t('pages.adminCoupons.baseMxnInputHint')}</span>
          {discountPreviewInfo ? (
            <div className="coupon-management-page__discountPreview" role="status" aria-live="polite">
              {t('pages.adminCoupons.discountPreview', {
                orderAmount: `${formatBaseMxn(discountPreviewInfo.orderAmount)} (${formatMoney(discountPreviewInfo.orderAmount)})`,
                savings: `${formatBaseMxn(discountPreviewInfo.savings)} (${formatMoney(discountPreviewInfo.savings)})`,
              })}
            </div>
          ) : null}
          <div className="coupon-management-page__formRow">
            <Form.Item name="applicableScope" label={t('pages.adminCoupons.applicableScope')}>
              <ShopSelect
                ariaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.applicableScope')}`}
                title={`${couponEditorLabel}: ${t('pages.adminCoupons.applicableScope')}`}
                popupClassName="shop-mobile-popup-layer"
                options={[
                  { value: 'ALL', label: t('pages.adminCoupons.applicableScopeAll') },
                  { value: 'CATEGORY', label: t('pages.adminCoupons.applicableScopeCategory') },
                  { value: 'PRODUCT', label: t('pages.adminCoupons.applicableScopeProduct') },
                ]}
              />
            </Form.Item>
            <Form.Item name="maxClaimsPerUser" label={t('pages.adminCoupons.maxClaimsPerUser')}>
              <ShopInputNumber
                min={1}
                max={100}
                precision={0}
                aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.maxClaimsPerUser')}`}
                title={`${couponEditorLabel}: ${t('pages.adminCoupons.maxClaimsPerUser')}`}
              />
            </Form.Item>
          </div>
          {watchedApplicableScope === 'CATEGORY' ? (
            <Form.Item
              name="applicableCategoryIds"
              label={t('pages.adminCoupons.applicableCategories')}
              rules={[{ required: true, type: 'array', min: 1, message: t('pages.adminCoupons.applicableCategories') }]}
            >
              <ShopMultiSelect
                mode="multiple"
                showSearch
                loading={scopeOptionsLoading}
                popupClassName="shop-mobile-popup-layer"
                options={scopeCategoryOptions}
                ariaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.applicableCategories')}`}
                title={`${couponEditorLabel}: ${t('pages.adminCoupons.applicableCategories')}`}
              />
            </Form.Item>
          ) : null}
          {watchedApplicableScope === 'PRODUCT' ? (
            <Form.Item
              name="applicableProductIds"
              label={t('pages.adminCoupons.applicableProducts')}
              rules={[{ required: true, type: 'array', min: 1, message: t('pages.adminCoupons.applicableProducts') }]}
            >
              <ShopMultiSelect
                mode="multiple"
                showSearch
                filterOption={false}
                loading={scopeProductLookupLoading}
                onSearch={handleScopeProductSearch}
                onOpenChange={(open) => {
                  if (open && scopeProducts.length === 0) {
                    void loadScopeProducts();
                  }
                }}
                popupClassName="shop-mobile-popup-layer"
                options={scopeProductOptions}
                ariaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.applicableProducts')}`}
                title={`${couponEditorLabel}: ${t('pages.adminCoupons.applicableProducts')}`}
              />
            </Form.Item>
          ) : null}
          <Form.Item name="scope" label={t('pages.adminCoupons.scope')}>
            <ShopSelect
              ariaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.scope')}`}
              title={`${couponEditorLabel}: ${t('pages.adminCoupons.scope')}`}
              popupClassName="shop-mobile-popup-layer"
              options={[
                { value: 'PUBLIC', label: t('pages.adminCoupons.publicClaim') },
                { value: 'ASSIGNED', label: t('pages.adminCoupons.adminAssigned') },
                { value: 'PRIVATE', label: t('pages.adminCoupons.privateScope') },
              ]}
            />
          </Form.Item>
          <Form.Item name="status" label={t('pages.adminCoupons.status')}>
            <ShopSelect ariaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.status')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.status')}`} popupClassName="shop-mobile-popup-layer" options={[{ value: 'ACTIVE', label: t('status.ACTIVE') }, { value: 'INACTIVE', label: t('status.INACTIVE') }]} />
          </Form.Item>
          <Form.Item label={t('pages.adminCoupons.validTime')}>
            <div role="group" aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.validTime')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.validTime')}`}>
              <label className="coupon-management-page__srOnly" htmlFor={validRangeStartInputId}>
                {`${couponEditorLabel}: ${t('pages.adminCoupons.validTime')} - ${t('common.start')}`}
              </label>
              <label className="coupon-management-page__srOnly" htmlFor={validRangeEndInputId}>
                {`${couponEditorLabel}: ${t('pages.adminCoupons.validTime')} - ${t('common.end')}`}
              </label>
              <Form.Item name="validRange" noStyle>
                <ShopRangePicker
                  showTime
                  startId={validRangeStartInputId}
                  endId={validRangeEndInputId}
                  className="coupon-management-page__rangePicker"
                  ariaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.validTime')}`}
                  startAriaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.validTime')} - ${t('common.start')}`}
                  endAriaLabel={`${couponEditorLabel}: ${t('pages.adminCoupons.validTime')} - ${t('common.end')}`}
                />
              </Form.Item>
            </div>
          </Form.Item>
          <Form.Item name="description" label={t('pages.adminCoupons.description')} rules={[{ max: couponDescriptionMaxChars, message: t('pages.adminCoupons.descriptionMaxLength', { count: couponDescriptionMaxChars }) }]}>
            <ShopTextArea rows={3} maxLength={couponDescriptionMaxChars} showCount aria-label={`${couponEditorLabel}: ${t('pages.adminCoupons.description')}`} title={`${couponEditorLabel}: ${t('pages.adminCoupons.description')}`} />
          </Form.Item>
        </Form>
      </ShopModal>

      <ShopModal
        className="profile-mobile-safe-modal coupon-management-page__grantModal"
        title={grantCoupon ? t('pages.adminCoupons.grantCouponWithName', { name: getCouponLabel(grantCoupon) }) : t('pages.adminCoupons.grantCoupon')}
        open={grantVisible}
        onOk={submitGrant}
        onClose={closeGrantModal}
        confirmLoading={grantSubmitting}
        okText={t('pages.adminCoupons.grant')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: couponMutationDisabled, 'aria-label': grantCouponLabel, title: grantCouponLabel }}
        cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${grantCouponLabel}`, title: `${t('common.cancel')}: ${grantCouponLabel}` }}
      >
        <Form form={grantForm} layout="vertical">
          <ShopAlert
            type="info"
            showIcon
            className="coupon-management__toolbarField"
            message={t('pages.adminCoupons.grantHelpTitle')}
            description={(
              <ShopSpace direction="vertical" size={6}>
                <span>{t('pages.adminCoupons.grantHelpDescription')}</span>
                <ShopTag color="blue">{t('pages.adminCoupons.grantLimit', { count: grantMaxUsers })}</ShopTag>
              </ShopSpace>
            )}
          />
          <Form.Item
            name="userIds"
            label={t('pages.adminCoupons.users')}
            rules={[
              { required: true, message: t('pages.adminCoupons.selectUsers') },
              {
                validator: (_, value: string[] = []) => {
                  if (!value?.length || value.length <= grantMaxUsers) return Promise.resolve();
                  return Promise.reject(new Error(t('pages.adminCoupons.grantLimitExceeded', { count: grantMaxUsers })));
                },
              },
            ]}
          >
            <ShopMultiSelect
              mode="multiple"
              showSearch
              filterOption={false}
              maxCount={grantMaxUsers}
              ariaLabel={`${grantCouponLabel}: ${t('pages.adminCoupons.users')}`}
              title={`${grantCouponLabel}: ${t('pages.adminCoupons.users')}`}
              onSearch={handleUserSearch}
              onOpenChange={(open) => {
                if (open && users.length === 0) {
                  loadUsers();
                }
              }}
              loading={userLookupLoading}
              popupClassName="shop-mobile-popup-layer"
              options={grantUserOptions}
              placeholder={t('pages.adminCoupons.selectTargetUsers')}
            />
          </Form.Item>
        </Form>
      </ShopModal>
      <ShopConfirm
        open={grantConfirmOpen}
        title={grantConfirmMeta?.title || t('pages.adminCoupons.grant')}
        okText={t('pages.adminCoupons.grant')}
        cancelText={t('common.cancel')}
        confirmLoading={grantSubmitting}
        okButtonProps={{
          'aria-label': grantConfirmMeta?.actionLabel,
          title: grantConfirmMeta?.actionLabel,
        }}
        cancelButtonProps={{
          'aria-label': grantConfirmMeta?.cancelLabel || t('common.cancel'),
          title: grantConfirmMeta?.cancelLabel || t('common.cancel'),
        }}
        className="profile-mobile-safe-modal coupon-management-page__grantConfirmModal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={confirmGrant}
        onCancel={closeGrantConfirm}
      />
    </div>
  );
};

export default CouponManagement;
