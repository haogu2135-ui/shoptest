import { useNavigate, useSearchParams } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table, Form } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopInputNumber from '../components/ShopInputNumber';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopModal from '../components/ShopModal';
import ShopConfirm from '../components/ShopConfirm';
import { DeleteOutlined, StopOutlined, CheckCircleOutlined, SafetyCertificateOutlined, TeamOutlined, MailOutlined, PhoneOutlined, DownloadOutlined, SearchOutlined, EditOutlined, GiftOutlined, ReloadOutlined } from '@ant-design/icons';
import { createApiAbortController, userApi } from '../api';
import { adminApi } from '../api/admin';
import type { AdminLoyaltyLedgerEntry, AdminRole, AdminUserLoyaltyResponse, User, UserAdminSummary } from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import {
  LOYALTY_ADJUST_PERMISSION,
  USERS_DELETE_PERMISSION,
  USERS_EXPORT_PERMISSION,
  USERS_STATUS_PERMISSION,
  USERS_WRITE_PERMISSION,
  getEffectiveRole,
  hasAdminPermission,
  isAdminRole,
  isSuperAdminRole,
  normalizeRole,
  roleColor,
  roleLabelKey,
} from '../utils/roles';
import { useDebounce } from '../hooks/useDebounce';
import { hasStoredValue } from '../utils/safeStorage';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import ShopButton from '../components/ShopButton';
import ShopProgress from '../components/ShopProgress';
import message from '../components/ShopMessage';
import ShopTag from '../components/ShopTag';
import ShopAlert from '../components/ShopAlert';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import ShopDivider from '../components/ShopDivider';
import './UserManagement.css';

const Title = ShopTypography.Title;
const Text = ShopTypography.Text;
type UserAccountStatus = 'ACTIVE' | 'BANNED' | 'GUEST';
const DEFAULT_USER_PAGE_SIZE = 20;
const LOYALTY_LEDGER_PAGE_SIZE = 10;
const LOYALTY_EVENT_LABEL_KEYS = new Set(['ORDER_EARN', 'ORDER_CLAWBACK', 'REDEEM_COUPON', 'ADMIN_ADJUST']);
const LOYALTY_TIER_COLORS: Record<string, string> = {
  BRONZE: 'default',
  SILVER: 'cyan',
  GOLD: 'gold',
  PAW_VIP: 'purple',
};
const mobilePopupClassNames = { popup: { root: 'shop-mobile-popup-layer' } };
const userAdminTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

type UserProfileFormValues = {
  email?: string;
  phone?: string;
  address?: string;
};

type LoyaltyAdjustFormValues = {
  pointsDelta?: number | null;
  reason?: string;
};

const isFormValidationError = (error: unknown): error is { errorFields: unknown[] } => (
  Boolean(error) && typeof error === 'object' && Array.isArray((error as { errorFields?: unknown }).errorFields)
);

const normalizeUserAccountStatus = (status?: string): UserAccountStatus => {
  const normalized = (status || 'ACTIVE').trim().toUpperCase();
  if (normalized === 'BANNED' || normalized === 'GUEST') {
    return normalized;
  }
  return 'ACTIVE';
};

const userStatusColors: Record<UserAccountStatus, string> = {
  ACTIVE: 'green',
  BANNED: 'red',
  GUEST: 'blue',
};

const UserManagement: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialKeyword = (searchParams.get('keyword') || '').trim();
  const [users, setUsers] = useState<User[]>([]);
  const [summary, setSummary] = useState<UserAdminSummary | null>(null);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [userLoadError, setUserLoadError] = useState<string | null>(null);
  const [userSnapshotLoaded, setUserSnapshotLoaded] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [keyword, setKeyword] = useState(initialKeyword);
  const lastSyncedUrlKeywordRef = useRef(initialKeyword);
  const debouncedKeyword = useDebounce(keyword.trim(), 300);
  const [roleFilter, setRoleFilter] = useState<string | undefined>();
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [currentUserId, setCurrentUserId] = useState(0);
  const [currentRole, setCurrentRole] = useState('');
  const [adminPermissions, setAdminPermissions] = useState<string[]>([]);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [profileSubmitting, setProfileSubmitting] = useState(false);
  const [loyaltyTarget, setLoyaltyTarget] = useState<User | null>(null);
  const [loyaltyData, setLoyaltyData] = useState<AdminUserLoyaltyResponse | null>(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const [loyaltyLedgerPage, setLoyaltyLedgerPage] = useState(1);
  const [loyaltyAdjusting, setLoyaltyAdjusting] = useState(false);
  const [roleConfirm, setRoleConfirm] = useState<{
    userId: number;
    nextRoleCode: string;
    title: string;
    description: string;
    confirmLabel: string;
  } | null>(null);
  const [roleConfirmLoading, setRoleConfirmLoading] = useState(false);
  const [pageState, setPageState] = useState({ page: 1, size: DEFAULT_USER_PAGE_SIZE, total: 0 });
  const fetchUsersRequestSeqRef = useRef(0);
  const fetchUsersAbortRef = useRef<AbortController | null>(null);
  const loyaltyFetchSeqRef = useRef(0);
  const loyaltyAbortRef = useRef<AbortController | null>(null);
  const loyaltyAdjustKeyRef = useRef('');
  const mountedRef = useRef(true);
  // Filter edits refetch from page 1, but the operator's chosen page size must
  // survive that reset rather than snapping back to the default.
  const pageSizeRef = useRef(DEFAULT_USER_PAGE_SIZE);
  const [profileForm] = Form.useForm<UserProfileFormValues>();
  const [loyaltyForm] = Form.useForm<LoyaltyAdjustFormValues>();
  const canManageRoles = isSuperAdminRole(currentRole);
  const canWriteUsers = hasAdminPermission(adminPermissions, currentRole, USERS_WRITE_PERMISSION);
  const canChangeUserStatus = hasAdminPermission(adminPermissions, currentRole, USERS_STATUS_PERMISSION);
  const canDeleteUsers = hasAdminPermission(adminPermissions, currentRole, USERS_DELETE_PERMISSION);
  const canExportUsers = hasAdminPermission(adminPermissions, currentRole, USERS_EXPORT_PERMISSION);
  const canAdjustLoyalty = hasAdminPermission(adminPermissions, currentRole, LOYALTY_ADJUST_PERMISSION);
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  const userActionDisabled = loading || Boolean(userLoadError) || !userSnapshotLoaded;
  const userActionUnavailableMessage = userLoadError || (loading ? t('common.loading') : t('pages.adminUsers.fetchFailed'));
  const formatRoleLabel = useCallback((roleValue?: string | null, fallbackName?: string | null) => {
    const rawValue = String(roleValue || '').trim();
    if (!rawValue) return fallbackName?.trim() || '-';
    if (fallbackName?.trim()) return fallbackName.trim();
    const normalized = normalizeRole(rawValue);
    if (normalized === 'USER' || normalized === 'ADMIN' || normalized === 'SUPER_ADMIN') {
      return t(roleLabelKey(normalized));
    }
    if (normalized === 'CUSTOMER_SERVICE') {
      return t('pages.adminUsers.roleValues.CUSTOMER_SERVICE', { defaultValue: t('adminLayout.support') });
    }
    return rawValue;
  }, [t]);

  const roleFilterOptions = useMemo(() => {
    const optionMap = new Map<string, { value: string; label: string }>();
    const addOption = (code: string, name?: string | null) => {
      const normalized = normalizeRole(code);
      if (!normalized || optionMap.has(normalized)) return;
      optionMap.set(normalized, { value: normalized, label: formatRoleLabel(normalized, name) });
    };
    addOption('USER');
    if (roles.length > 0) {
      roles.forEach((role) => addOption(role.code, role.name));
    } else {
      addOption('ADMIN');
      addOption('CUSTOMER_SERVICE');
      addOption('SUPER_ADMIN');
    }
    return Array.from(optionMap.values());
  }, [formatRoleLabel, roles]);

  const localUserHealth = useMemo(() => {
    const metrics = { activeUsers: 0, admins: 0, bannedUsers: 0, missingEmail: 0, missingPhone: 0 };
    users.forEach((user) => {
      const status = normalizeUserAccountStatus(user.status);
      if (status === 'ACTIVE') metrics.activeUsers += 1;
      if (isAdminRole(getEffectiveRole(user.role, user.roleCode))) metrics.admins += 1;
      if (status === 'BANNED') metrics.bannedUsers += 1;
      if (!user.email?.trim()) metrics.missingEmail += 1;
      if (!user.phone?.trim()) metrics.missingPhone += 1;
    });
    const { activeUsers, admins, bannedUsers, missingEmail, missingPhone } = metrics;
    const adminRatio = users.length ? admins / users.length : 0;
    const adminRisk = adminRatio > 0.25 && users.length >= 4 ? 1 : 0;
    const score = Math.max(0, 100 - bannedUsers * 8 - missingEmail * 10 - missingPhone * 4 - adminRisk * 18);

    return {
      activeUsers,
      admins,
      bannedUsers,
      missingEmail,
      missingPhone,
      score,
    };
  }, [users]);

  const userHealth = {
    activeUsers: summary?.activeUsers ?? localUserHealth.activeUsers,
    admins: summary?.adminUsers ?? localUserHealth.admins,
    bannedUsers: summary?.bannedUsers ?? localUserHealth.bannedUsers,
    missingEmail: summary?.missingEmailUsers ?? localUserHealth.missingEmail,
    missingPhone: summary?.missingPhoneUsers ?? localUserHealth.missingPhone,
    score: summary?.healthScore ?? localUserHealth.score,
    adminRatioPercent: summary?.adminRatioPercent ?? 0,
  };
  const userHealthLabels = {
    score: `${t('pages.adminUsers.healthScore')}: ${userHealth.score}`,
    activeUsers: `${t('pages.adminUsers.activeUsers')}: ${userHealth.activeUsers}`,
    admins: `${t('pages.adminUsers.adminUsers')}: ${userHealth.admins}`,
    missingEmail: `${t('pages.adminUsers.missingEmail')}: ${userHealth.missingEmail}`,
    missingPhone: `${t('pages.adminUsers.missingPhone')}: ${userHealth.missingPhone}`,
  };

  const getUserReadiness = (user: User) => {
    let readySignals = 0;
    if (user.username?.trim()) readySignals += 1;
    if (user.email?.trim()) readySignals += 1;
    if (user.phone?.trim()) readySignals += 1;
    if (normalizeUserAccountStatus(user.status) === 'ACTIVE') readySignals += 1;
    return readySignals;
  };

  const fetchUsers = useCallback(async (page = 1, size = DEFAULT_USER_PAGE_SIZE, keywordOverride?: string) => {
    // Filter edits and pagination can leave several fetches in flight at once. Each
    // run claims a sequence number so only the newest response is applied; a slower
    // earlier request must not overwrite the list the operator is now looking at.
    const requestSeq = fetchUsersRequestSeqRef.current + 1;
    fetchUsersRequestSeqRef.current = requestSeq;
    fetchUsersAbortRef.current?.abort();
    const abortController = createApiAbortController();
    fetchUsersAbortRef.current = abortController;
    try {
      setLoading(true);
      const resolvedKeyword = (keywordOverride !== undefined ? keywordOverride : debouncedKeyword).trim() || undefined;
      const params = { keyword: resolvedKeyword, role: roleFilter, status: statusFilter, page, size };
      const [usersResult, summaryResult] = await Promise.allSettled([
        adminApi.getUsersPage(params, { signal: abortController.signal }),
        adminApi.getUserSummary({ keyword: params.keyword, role: params.role, status: params.status }, { signal: abortController.signal }),
      ]);
      if (!mountedRef.current || abortController.signal.aborted || fetchUsersRequestSeqRef.current !== requestSeq) return;
      if (usersResult.status === 'rejected') {
        throw usersResult.reason;
      }
      const usersResponse = usersResult.value;
      setUserLoadError(null);
      setUsers(usersResponse.data.items || []);
      const resolvedSize = usersResponse.data.size || size;
      pageSizeRef.current = resolvedSize;
      setPageState({
        page: usersResponse.data.page || page,
        size: resolvedSize,
        total: usersResponse.data.total || 0,
      });
      if (summaryResult.status === 'fulfilled') {
        setSummary(summaryResult.value.data || null);
      } else {
        reportNonBlockingError('UserManagement.fetchSummary', summaryResult.reason);
        setSummary(null);
        setUserLoadError(getApiErrorMessage(summaryResult.reason, t('pages.adminUsers.fetchFailed'), language));
      }
      setUserSnapshotLoaded(true);
    } catch (error: unknown) {
      if (abortController.signal.aborted || !mountedRef.current || fetchUsersRequestSeqRef.current !== requestSeq) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminUsers.fetchFailed'), language);
      setUserLoadError(errorMessage);
      message.error(errorMessage);
    } finally {
      if (fetchUsersAbortRef.current === abortController) fetchUsersAbortRef.current = null;
      if (mountedRef.current && fetchUsersRequestSeqRef.current === requestSeq) {
        setLoading(false);
      }
    }
  }, [debouncedKeyword, language, roleFilter, statusFilter, t]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fetchUsersRequestSeqRef.current += 1;
      fetchUsersAbortRef.current?.abort();
      fetchUsersAbortRef.current = null;
      loyaltyFetchSeqRef.current += 1;
      loyaltyAbortRef.current?.abort();
      loyaltyAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    const nextUrlKeyword = (searchParams.get('keyword') || '').trim();
    if (nextUrlKeyword !== lastSyncedUrlKeywordRef.current) {
      lastSyncedUrlKeywordRef.current = nextUrlKeyword;
      setKeyword(nextUrlKeyword);
    }
  }, [searchParams]);

  useEffect(() => {
    // Filter changes reset to the first page but must keep the page size the
    // operator picked from the size changer, rather than snapping back to the
    // default and silently shrinking a 100-row view to 20.
    fetchUsers(1, pageSizeRef.current);
  }, [fetchUsers]);

  useEffect(() => {
    if (!hasStoredValue('token')) return;
    let disposed = false;
    const abortController = createApiAbortController();
    userApi.getProfile({ signal: abortController.signal })
      .then((res) => {
        if (disposed || abortController.signal.aborted) return;
        setCurrentUserId(Number(res.data.id || 0));
        setCurrentRole(getEffectiveRole(res.data.role, res.data.roleCode));
      })
      .catch(() => {
        if (disposed || abortController.signal.aborted) return;
        setCurrentUserId(0);
        setCurrentRole('');
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const abortController = createApiAbortController();
    adminApi.getMyPermissions({ signal: abortController.signal })
      .then((res) => {
        if (disposed || abortController.signal.aborted) return;
        const resolvedRole = getEffectiveRole(res.data?.role, res.data?.roleCode);
        if (resolvedRole) setCurrentRole(resolvedRole);
        setAdminPermissions(res.data?.permissions || []);
      })
      .catch(() => {
        if (disposed || abortController.signal.aborted) return;
        setAdminPermissions([]);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, []);

  useEffect(() => {
    if (!canManageRoles) {
      setRoles([]);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    adminApi.getRoles({ signal: abortController.signal })
      .then((res) => {
        if (!disposed && !abortController.signal.aborted) setRoles(res.data || []);
      })
      .catch(() => {
        if (!disposed && !abortController.signal.aborted) setRoles([]);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [canManageRoles]);

  const handleRoleCodeChange = async (userId: number, roleCode: string) => {
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    try {
      await adminApi.assignUserRole(userId, roleCode);
      message.success(t('pages.adminUsers.roleUpdated'));
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      message.error(getApiErrorMessage(error, t('messages.updateFailed'), language));
    }
  };

  const confirmRoleCodeChange = (user: User, nextRoleCode: string) => {
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    const userLabel = user.username || user.email || `#${user.id}`;
    const matchedRole = roles.find((role) => String(role.code || '').trim().toUpperCase() === String(nextRoleCode || '').trim().toUpperCase());
    const nextRoleLabel = formatRoleLabel(nextRoleCode, matchedRole?.name);
    const confirmLabel = `${t('pages.adminUsers.roleCode')}: ${userLabel} -> ${nextRoleLabel}`;
    setRoleConfirm({
      userId: user.id,
      nextRoleCode,
      title: confirmLabel,
      description: `${userLabel} -> ${nextRoleLabel}`,
      confirmLabel,
    });
  };

  const closeRoleConfirm = () => {
    if (roleConfirmLoading) return;
    setRoleConfirm(null);
  };

  const submitRoleConfirm = async () => {
    if (!roleConfirm) return;
    setRoleConfirmLoading(true);
    try {
      await handleRoleCodeChange(roleConfirm.userId, roleConfirm.nextRoleCode);
      setRoleConfirm(null);
    } finally {
      setRoleConfirmLoading(false);
    }
  };

  const handleExport = async () => {
    if (!canExportUsers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    setExporting(true);
    try {
      const res = await adminApi.exportUsers({ keyword: debouncedKeyword || undefined, role: roleFilter, status: statusFilter });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'admin-users.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error: unknown) {
      message.error(getApiErrorMessage(error, t('pages.adminUsers.exportFailed'), language));
    } finally {
      setExporting(false);
    }
  };

  const handleToggleStatus = async (user: User) => {
    const currentStatus = normalizeUserAccountStatus(user.status);
    if (currentStatus === 'GUEST') {
      message.info(t('pages.adminUsers.guestStatusLocked'));
      return;
    }
    if (!canChangeUserStatus) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    const newStatus = currentStatus === 'ACTIVE' ? 'BANNED' : 'ACTIVE';
    try {
      await adminApi.updateUser(user.id, { status: newStatus });
      message.success(newStatus === 'BANNED' ? t('pages.adminUsers.banned') : t('pages.adminUsers.unbanned'));
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      message.error(getApiErrorMessage(error, t('messages.operationFailed'), language));
    }
  };

  const openProfileModal = (user: User) => {
    if (!canWriteUsers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    setEditingUser(user);
    profileForm.resetFields();
    profileForm.setFieldsValue({
      address: user.address || '',
    });
  };

  const handleProfileSubmit = async () => {
    if (!editingUser) return;
    if (!canWriteUsers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    try {
      const values = await profileForm.validateFields();
      setProfileSubmitting(true);
      await adminApi.updateUser(editingUser.id, {
        address: values.address?.trim() || '',
      });
      message.success(t('pages.adminUsers.profileUpdated'));
      setEditingUser(null);
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      message.error(getApiErrorMessage(error, t('messages.updateFailed'), language));
    } finally {
      setProfileSubmitting(false);
    }
  };

  const closeProfileModal = () => {
    if (profileSubmitting) return;
    setEditingUser(null);
    profileForm.resetFields();
  };

  const loadUserLoyalty = useCallback(async (userId: number, page = 1) => {
    const requestSeq = loyaltyFetchSeqRef.current + 1;
    loyaltyFetchSeqRef.current = requestSeq;
    loyaltyAbortRef.current?.abort();
    const abortController = createApiAbortController();
    loyaltyAbortRef.current = abortController;
    const isCurrentRequest = () => mountedRef.current
      && loyaltyFetchSeqRef.current === requestSeq
      && !abortController.signal.aborted;
    setLoyaltyLoading(true);
    setLoyaltyError(null);
    try {
      const response = await adminApi.getUserLoyalty(
        userId,
        { page: Math.max(0, page - 1), size: LOYALTY_LEDGER_PAGE_SIZE },
        { signal: abortController.signal },
      );
      if (!isCurrentRequest()) return;
      setLoyaltyData(response.data);
      setLoyaltyLedgerPage(page);
    } catch (error: unknown) {
      if (!isCurrentRequest()) return;
      const errorMessage = getApiErrorMessage(error, t('pages.adminLoyalty.loadFailed'), language);
      setLoyaltyError(errorMessage);
      message.error(errorMessage);
    } finally {
      const shouldUpdateLoading = isCurrentRequest();
      if (loyaltyAbortRef.current === abortController) {
        loyaltyAbortRef.current = null;
      }
      if (shouldUpdateLoading) {
        setLoyaltyLoading(false);
      }
    }
  }, [language, t]);

  const openLoyaltyModal = (user: User) => {
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    setLoyaltyTarget(user);
    setLoyaltyData(null);
    setLoyaltyError(null);
    setLoyaltyLedgerPage(1);
    loyaltyAdjustKeyRef.current = '';
    loyaltyForm.resetFields();
    void loadUserLoyalty(user.id, 1);
  };

  const closeLoyaltyModal = () => {
    if (loyaltyAdjusting) return;
    loyaltyFetchSeqRef.current += 1;
    loyaltyAbortRef.current?.abort();
    loyaltyAbortRef.current = null;
    loyaltyAdjustKeyRef.current = '';
    setLoyaltyTarget(null);
    setLoyaltyData(null);
    setLoyaltyError(null);
    setLoyaltyLoading(false);
    loyaltyForm.resetFields();
  };

  const handleLoyaltyAdjust = async () => {
    if (!loyaltyTarget || loyaltyAdjusting) return;
    if (!canAdjustLoyalty) {
      message.error(t('pages.adminLoyalty.noAdjustPermission'));
      return;
    }
    try {
      const values = await loyaltyForm.validateFields();
      const rawDelta = Number(values.pointsDelta);
      if (!Number.isInteger(rawDelta) || rawDelta === 0) {
        message.error(t('pages.adminLoyalty.pointsDeltaRequired'));
        return;
      }
      const trimmedReason = String(values.reason || '').trim();
      if (!trimmedReason) {
        message.error(t('pages.adminLoyalty.reasonRequired'));
        return;
      }
      if (!loyaltyAdjustKeyRef.current) {
        loyaltyAdjustKeyRef.current = `adm-${loyaltyTarget.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      }
      setLoyaltyAdjusting(true);
      const response = await adminApi.adjustUserLoyalty(loyaltyTarget.id, {
        pointsDelta: rawDelta,
        reason: trimmedReason,
        idempotencyKey: loyaltyAdjustKeyRef.current,
      });
      if (!mountedRef.current) return;
      loyaltyAdjustKeyRef.current = '';
      loyaltyForm.resetFields();
      if (response.data?.idempotentReplay) {
        message.info(t('pages.adminLoyalty.adjustReplayNotice'));
      } else {
        const signedDelta = rawDelta > 0 ? `+${rawDelta}` : String(rawDelta);
        message.success(t('pages.adminLoyalty.adjustSuccess', {
          delta: signedDelta,
          balance: response.data?.account?.pointsBalance ?? 0,
        }));
      }
      await loadUserLoyalty(loyaltyTarget.id, 1);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.adminLoyalty.adjustFailed'), language));
    } finally {
      if (mountedRef.current) {
        setLoyaltyAdjusting(false);
      }
    }
  };

  const formatLoyaltyEventLabel = useCallback((eventType?: string) => {
    const normalized = String(eventType || '').trim().toUpperCase();
    if (LOYALTY_EVENT_LABEL_KEYS.has(normalized)) {
      return t(`pages.adminLoyalty.eventLabels.${normalized}`);
    }
    return normalized || '-';
  }, [t]);

  const handleDelete = async (id: number) => {
    if (!canDeleteUsers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    try {
      await adminApi.deleteUser(id);
      message.success(t('messages.deleteSuccess'));
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      message.error(getApiErrorMessage(error, t('messages.deleteFailed'), language));
    }
  };

  const columns = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 60, onCell: () => userAdminTableCell('ID') },
    { title: t('pages.adminUsers.username'), dataIndex: 'username', key: 'username', width: 120, onCell: () => userAdminTableCell(t('pages.adminUsers.username')) },
    { title: t('pages.adminUsers.email'), dataIndex: 'email', key: 'email', width: 190, onCell: () => userAdminTableCell(t('pages.adminUsers.email')) },
    {
      title: t('pages.adminUsers.phone'),
      dataIndex: 'phone',
      key: 'phone',
      width: 140,
      className: 'user-management-page__phoneCell',
      onCell: () => userAdminTableCell(t('pages.adminUsers.phone')),
      render: (v: string) => v || '-',
    },
    {
      title: t('pages.adminUsers.roleCode'),
      dataIndex: 'roleCode',
      key: 'roleCode',
      width: 185,
      onCell: () => userAdminTableCell(t('pages.adminUsers.roleCode')),
      render: (roleCode: string, record: User) => {
        const userLabel = record.username || record.email || `#${record.id}`;
        const isSelf = record.id === currentUserId;
        const effectiveRole = getEffectiveRole(record.role, roleCode);
        const displayRoleCode = normalizeRole(roleCode) || effectiveRole;
        const matchedRole = roles.find((role) => normalizeRole(role.code) === displayRoleCode);
        const displayRoleColor = displayRoleCode === 'CUSTOMER_SERVICE'
          ? 'purple'
          : roleColor(displayRoleCode) !== 'default'
            ? roleColor(displayRoleCode)
            : roleColor(effectiveRole);
        const roleSelectLabel = `${t('pages.adminUsers.roleCode')}: ${userLabel}`;
        if (isSelf || !canManageRoles) {
          return <ShopTag color={displayRoleColor}>{formatRoleLabel(displayRoleCode, matchedRole?.name)}</ShopTag>;
        }
        const selectOptionMap = new Map<string, { value: string; label: string }>();
        selectOptionMap.set('USER', { value: 'USER', label: formatRoleLabel('USER') });
        roles.forEach((role) => {
          const normalized = normalizeRole(role.code);
          if (normalized) {
            selectOptionMap.set(normalized, { value: role.code, label: formatRoleLabel(role.code, role.name) });
          }
        });
        if (displayRoleCode && !selectOptionMap.has(displayRoleCode)) {
          selectOptionMap.set(displayRoleCode, { value: displayRoleCode, label: formatRoleLabel(displayRoleCode, matchedRole?.name) });
        }
        return (
          <ShopSelect
            size="small"
            value={displayRoleCode}
            className="user-management-page__roleCodeSelect"
            ariaLabel={roleSelectLabel}
            title={roleSelectLabel}
            disabled={userActionDisabled} popupClassName="shop-mobile-popup-layer"
            onChange={(val) => { if (!val) return; confirmRoleCodeChange(record, val); }}
            options={Array.from(selectOptionMap.values())}
          />
        );
      },
    },
    {
      title: t('pages.adminUsers.role'),
      dataIndex: 'role',
      key: 'role',
      width: 120,
      onCell: () => userAdminTableCell(t('pages.adminUsers.role')),
      render: (role: string) => <ShopTag color={roleColor(role)}>{formatRoleLabel(role)}</ShopTag>,
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      width: 90,
      onCell: () => userAdminTableCell(t('common.status')),
      render: (status: string) => {
        const normalizedStatus = normalizeUserAccountStatus(status);
        const statusLabel = normalizedStatus === 'ACTIVE'
          ? t('pages.adminUsers.normal')
          : normalizedStatus === 'BANNED'
            ? t('pages.adminUsers.bannedStatus')
            : t('status.GUEST');
        return (
          <ShopTag color={userStatusColors[normalizedStatus]}>
            {statusLabel}
          </ShopTag>
        );
      },
    },
    {
      title: t('pages.adminUsers.readiness'),
      key: 'readiness',
      width: 130,
      onCell: () => userAdminTableCell(t('pages.adminUsers.readiness')),
      render: (_: unknown, record: User) => {
        const readySignals = getUserReadiness(record);
        return (
          <ShopTag color={readySignals >= 4 ? 'green' : readySignals >= 3 ? 'orange' : 'red'}>
            {t('pages.adminUsers.readySignals', { count: readySignals })}
          </ShopTag>
        );
      },
    },
    {
      title: t('pages.adminUsers.createdAt'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 170,
      onCell: () => userAdminTableCell(t('pages.adminUsers.createdAt')),
      render: (v: string) => formatSafeDateTime(v, language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US', '-'),
    },
    {
      title: t('common.actions'),
      key: 'action',
      width: 280,
      onCell: () => userAdminTableCell(t('common.actions')),
      render: (_: unknown, record: User) => {
        const userLabel = record.username || record.email || `#${record.id}`;
        const isSelf = record.id === currentUserId;
        const targetRole = getEffectiveRole(record.role, record.roleCode);
        const targetPrivileged = isAdminRole(targetRole);
        const normalizedStatus = normalizeUserAccountStatus(record.status);
        const isGuest = normalizedStatus === 'GUEST';
        const profileEditDisabled = userActionDisabled || !canWriteUsers || (targetPrivileged && !canManageRoles && !isSelf);
        const statusActionDisabled = userActionDisabled || !canChangeUserStatus || isSelf || isGuest || (targetPrivileged && !canManageRoles);
        const deleteDisabled = userActionDisabled || !canDeleteUsers || isSelf || (targetPrivileged && !canManageRoles);
        const statusActionLabel = isGuest
          ? t('status.GUEST')
          : normalizedStatus === 'ACTIVE'
            ? t('pages.adminUsers.ban')
            : t('pages.adminUsers.unban');
        const editActionLabel = `${t('common.edit')}: ${userLabel}`;
        const loyaltyActionLabel = `${t('pages.adminLoyalty.manageButton')}: ${userLabel}`;
        const accountStatusActionLabel = `${statusActionLabel}: ${userLabel}`;
        const deleteActionLabel = `${t('common.delete')}: ${userLabel}`;
        const statusConfirmTitle = normalizedStatus === 'ACTIVE'
          ? t('pages.adminUsers.banConfirm', { user: userLabel })
          : t('pages.adminUsers.unbanConfirm', { user: userLabel });
        return (
          <ShopSpace size="small" wrap className="user-management-page__tableActions">
            {!isGuest ? (
              <ShopButton
                size="small"
                icon={<GiftOutlined />}
                aria-label={loyaltyActionLabel}
                title={loyaltyActionLabel}
                disabled={userActionDisabled}
                onClick={() => openLoyaltyModal(record)}
              >
                {t('pages.adminLoyalty.manageButton')}
              </ShopButton>
            ) : null}
            <ShopButton size="small" icon={<EditOutlined />} aria-label={editActionLabel} title={editActionLabel} disabled={profileEditDisabled} onClick={() => openProfileModal(record)}>
              {t('common.edit')}
            </ShopButton>
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              title={statusConfirmTitle}
              onConfirm={() => handleToggleStatus(record)}
              disabled={statusActionDisabled}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ disabled: userActionDisabled, 'aria-label': accountStatusActionLabel, title: accountStatusActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${accountStatusActionLabel}`, title: `${t('common.cancel')}: ${accountStatusActionLabel}` }}
            >
              <ShopButton
                size="small"
                icon={normalizedStatus === 'ACTIVE' ? <StopOutlined /> : <CheckCircleOutlined />}
                danger={normalizedStatus === 'ACTIVE'}
                type={normalizedStatus === 'BANNED' ? 'primary' : 'default'}
                aria-label={accountStatusActionLabel}
                title={accountStatusActionLabel}
                disabled={statusActionDisabled}
              >
                {statusActionLabel}
              </ShopButton>
            </ShopPopconfirm>
            <ShopPopconfirm rootClassName="shop-mobile-popup-layer"
              title={`${t('pages.adminUsers.deleteConfirm')}: ${userLabel}`}
              onConfirm={() => handleDelete(record.id)}
              disabled={deleteDisabled}
              okText={t('common.confirm')}
              cancelText={t('common.cancel')}
              okButtonProps={{ danger: true, disabled: userActionDisabled, 'aria-label': deleteActionLabel, title: deleteActionLabel }}
              cancelButtonProps={{ 'aria-label': `${t('common.cancel')}: ${deleteActionLabel}`, title: `${t('common.cancel')}: ${deleteActionLabel}` }}
            >
              <ShopButton size="small" danger icon={<DeleteOutlined />} aria-label={deleteActionLabel} title={deleteActionLabel} disabled={deleteDisabled}>
                {t('common.delete')}
              </ShopButton>
            </ShopPopconfirm>
          </ShopSpace>
        );
      },
    },
  ];

  const pageLabel = t('pages.adminUsers.title');
  const keywordSearchLabel = `${pageLabel}: ${t('pages.adminUsers.searchPlaceholder')}`;
  const roleFilterLabel = `${pageLabel}: ${t('pages.adminUsers.role')}`;
  const statusFilterLabel = `${pageLabel}: ${t('common.status')}`;
  const searchActionLabel = `${pageLabel}: ${t('common.search')}`;
  const exportActionLabel = `${pageLabel}: ${t('pages.adminUsers.export')}`;
  const editingUserLabel = editingUser?.username || editingUser?.email || (editingUser ? `#${editingUser.id}` : t('pages.adminUsers.editProfile'));
  const loyaltyTargetLabel = loyaltyTarget?.username || loyaltyTarget?.email || (loyaltyTarget ? `#${loyaltyTarget.id}` : '');
  const loyaltyModalTitle = t('pages.adminLoyalty.modalTitle', { user: loyaltyTargetLabel });
  const loyaltyDateLocale = language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US';
  const saveProfileActionLabel = `${t('common.save')}: ${editingUserLabel}`;
  const cancelProfileActionLabel = `${t('common.cancel')}: ${editingUserLabel}`;
  const userPaginationItemRender = useMemo(() => buildPaginationItemRender(
    `${t('common.previousPage')}: ${pageLabel}`,
    `${t('common.nextPage')}: ${pageLabel}`,
    `${t('common.previousPages')}: ${pageLabel}`,
    `${t('common.nextPages')}: ${pageLabel}`,
  ), [pageLabel, t]);
  const showInitialUserLoading = loading && !userSnapshotLoaded;
  const userSnapshotUnavailable = Boolean(userLoadError) && !userSnapshotLoaded;
  const canRenderUserSnapshot = !showInitialUserLoading && !userSnapshotUnavailable;

  return (
    <div className="user-management-page">
      <Title level={4}>{t('pages.adminUsers.title')}</Title>
      <ShopDivider />
      {userLoadError && userSnapshotLoaded ? (
        <ShopAlert
          className="user-management-page__alert"
          type="warning"
          showIcon
          message={userLoadError}
          description={t('pages.adminUsers.staleDataWarning')}
          action={(
            <ShopSpace wrap data-admin-users-stale-recovery="true">
              <ShopButton size="small" type="primary" loading={loading} onClick={() => fetchUsers(pageState.page, pageState.size)}>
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

      {userLoadError && !userSnapshotLoaded ? (
        <div className="user-management-page__error" data-admin-users-load-recovery="true">
          <PageError
            title={t('pages.adminUsers.fetchFailed')}
            description={userLoadError}
            actions={[
              {
                key: 'retry',
                label: t('common.retry'),
                onClick: () => { void fetchUsers(pageState.page, pageState.size); },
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

      {showInitialUserLoading ? (
        <ShopCard
          className="user-management-page__loadingState"
          loading
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label={t('common.loading')}
        />
      ) : null}

      {canRenderUserSnapshot ? (
        <>
      <ShopCard className="user-management-page__toolbar">
        <ShopSpace wrap className="user-management-page__filters">
          <ShopInput
            allowClear
            prefix={<SearchOutlined />}
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                fetchUsers(1, pageSizeRef.current, keyword.trim());
              }
            }}
            disabled={userActionDisabled}
            placeholder={t('pages.adminUsers.searchPlaceholder')}
            aria-label={keywordSearchLabel}
            title={keywordSearchLabel}
            className="user-management-page__keywordInput"
          />
          <ShopSelect
            allowClear
            value={roleFilter}
            onChange={(value) => setRoleFilter(value || undefined)}
            disabled={userActionDisabled}
            placeholder={t('pages.adminUsers.role')}
            className="user-management-page__roleFilter"
            ariaLabel={roleFilterLabel}
            title={roleFilterLabel} popupClassName="shop-mobile-popup-layer"
            options={roleFilterOptions}
          />
          <ShopSelect
            allowClear
            value={statusFilter}
            onChange={(value) => setStatusFilter(value || undefined)}
            disabled={userActionDisabled}
            placeholder={t('common.status')}
            className="user-management-page__statusFilter"
            ariaLabel={statusFilterLabel}
            title={statusFilterLabel} popupClassName="shop-mobile-popup-layer"
            options={[
              { value: 'ACTIVE', label: t('status.ACTIVE') },
              { value: 'BANNED', label: t('status.BANNED') },
              { value: 'GUEST', label: t('status.GUEST') },
            ]}
          />
          <ShopButton onClick={() => fetchUsers(1, pageState.size, keyword.trim())} type="primary" icon={<SearchOutlined />} disabled={userActionDisabled} aria-label={searchActionLabel} title={searchActionLabel}>{t('common.search')}</ShopButton>
          {canExportUsers ? (
            <ShopButton onClick={handleExport} icon={<DownloadOutlined />} loading={exporting} disabled={userActionDisabled} aria-label={exportActionLabel} title={exportActionLabel}>{t('pages.adminUsers.export')}</ShopButton>
          ) : null}
        </ShopSpace>
      </ShopCard>
      <section className="user-management-page__health" aria-label={t('pages.adminUsers.healthTitle')}>
        <div className="user-management-page__healthCopy">
          <Text className="user-management-page__eyebrow">{t('pages.adminUsers.healthEyebrow')}</Text>
          <Title level={5}>{t('pages.adminUsers.healthTitle')}</Title>
          <Text type="secondary">{t('pages.adminUsers.healthSubtitle')}</Text>
        </div>
        <div className="user-management-page__score" role="group" aria-label={userHealthLabels.score} title={userHealthLabels.score}>
          <ShopProgress
            type="circle"
            percent={userHealth.score}
            size={86}
            strokeColor={userHealth.score >= 80 ? '#2f855a' : userHealth.score >= 60 ? '#d97706' : '#dc2626'}
            format={(value) => `${value || 0}`}
          />
          <Text type="secondary">{t('pages.adminUsers.healthScore')}</Text>
        </div>
        <div className="user-management-page__healthGrid">
          <div className="user-management-page__healthItem" role="group" aria-label={userHealthLabels.activeUsers} title={userHealthLabels.activeUsers}>
            <TeamOutlined />
            <strong>{userHealth.activeUsers}</strong>
            <span>{t('pages.adminUsers.activeUsers')}</span>
          </div>
          <div className={`user-management-page__healthItem ${userHealth.admins > 2 ? 'is-risk' : ''}`} role="group" aria-label={userHealthLabels.admins} title={userHealthLabels.admins}>
            <SafetyCertificateOutlined />
            <strong>{userHealth.admins}</strong>
            <span>{t('pages.adminUsers.adminUsers')}</span>
          </div>
          <div className={`user-management-page__healthItem ${userHealth.missingEmail ? 'is-risk' : ''}`} role="group" aria-label={userHealthLabels.missingEmail} title={userHealthLabels.missingEmail}>
            <MailOutlined />
            <strong>{userHealth.missingEmail}</strong>
            <span>{t('pages.adminUsers.missingEmail')}</span>
          </div>
          <div className={`user-management-page__healthItem ${userHealth.missingPhone ? 'is-risk' : ''}`} role="group" aria-label={userHealthLabels.missingPhone} title={userHealthLabels.missingPhone}>
            <PhoneOutlined />
            <strong>{userHealth.missingPhone}</strong>
            <span>{t('pages.adminUsers.missingPhone')}</span>
          </div>
        </div>
      </section>
      <Table
        className="user-management-page__mobileCardTable"
        columns={columns}
        dataSource={users}
        rowKey="id"
        loading={loading}
        pagination={{
          current: pageState.page,
          pageSize: pageState.size,
          total: pageState.total,
          pageSizeOptions: [10, 20, 50, 100],
          showSizeChanger: true,
          showTotal: (total) => t('pages.adminUsers.total', { count: total }),
          itemRender: userPaginationItemRender,
          onChange: (page, size) => fetchUsers(page, size),
        }}
        bordered
        size="middle"
        scroll={{ x: 1500 }}
      />
        </>
      ) : null}
      <ShopModal
        className="profile-mobile-safe-modal user-management-page__profileModal"
        title={t('pages.adminUsers.editProfile')}
        open={Boolean(editingUser)}
        onOk={handleProfileSubmit}
        onClose={closeProfileModal}
        confirmLoading={profileSubmitting}
        okText={t('common.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ disabled: userActionDisabled, 'aria-label': saveProfileActionLabel, title: saveProfileActionLabel }}
        cancelButtonProps={{ 'aria-label': cancelProfileActionLabel, title: cancelProfileActionLabel }}
      >
        <Form form={profileForm} layout="vertical">
          <ShopAlert
            type="info"
            showIcon
            className="user-management-page__identityReadOnlyNote"
            message={t('pages.adminUsers.identityReadOnlyNote')}
          />
          <Form.Item label={t('pages.adminUsers.username')}>
            <ShopInput value={editingUser?.username || ''} disabled aria-label={`${editingUserLabel}: ${t('pages.adminUsers.username')}`} title={`${editingUserLabel}: ${t('pages.adminUsers.username')}`} />
          </Form.Item>
          <Form.Item label={t('pages.adminUsers.email')}>
            <ShopInput value={editingUser?.email || ''} disabled autoComplete="email" aria-label={`${editingUserLabel}: ${t('pages.adminUsers.email')}`} title={`${editingUserLabel}: ${t('pages.adminUsers.email')}`} />
          </Form.Item>
          <Form.Item label={t('pages.adminUsers.phone')}>
            <ShopInput value={editingUser?.phone || ''} disabled autoComplete="tel" inputMode="tel" aria-label={`${editingUserLabel}: ${t('pages.adminUsers.phone')}`} title={`${editingUserLabel}: ${t('pages.adminUsers.phone')}`} />
          </Form.Item>
          <Form.Item
            name="address"
            label={t('pages.adminUsers.address')}
            rules={[{ max: 260, message: t('pages.adminUsers.addressTooLong') }]}
          >
            <ShopTextArea rows={3} maxLength={260} showCount autoComplete="street-address" aria-label={`${editingUserLabel}: ${t('pages.adminUsers.address')}`} title={`${editingUserLabel}: ${t('pages.adminUsers.address')}`} />
          </Form.Item>
        </Form>
      </ShopModal>
      <ShopModal
        className="profile-mobile-safe-modal user-management-page__loyaltyModal"
        title={loyaltyModalTitle}
        open={Boolean(loyaltyTarget)}
        onClose={closeLoyaltyModal}
        footer={null}
        width={760}
        maskClosable={!loyaltyAdjusting}
        closable={!loyaltyAdjusting}
        closeLabel={t('common.close', { defaultValue: 'Close' })}
      >
        <div className="user-management-page__loyaltyBody" data-testid="admin-loyalty-modal">
          {loyaltyError ? (
            <ShopAlert
              type="error"
              showIcon
              message={loyaltyError}
              action={loyaltyTarget ? (
                <ShopButton size="small" icon={<ReloadOutlined />} onClick={() => { void loadUserLoyalty(loyaltyTarget.id, loyaltyLedgerPage); }}>
                  {t('common.retry')}
                </ShopButton>
              ) : undefined}
            />
          ) : null}

          {loyaltyData?.account ? (
            <div className="user-management-page__loyaltySummary">
              <div className="user-management-page__loyaltyStat">
                <span>{t('pages.adminLoyalty.tierColumn')}</span>
                <ShopTag color={LOYALTY_TIER_COLORS[loyaltyData.account.tier] || 'default'}>
                  {loyaltyData.account.tier} ({loyaltyData.account.tierMultiplier}x)
                </ShopTag>
              </div>
              <div className="user-management-page__loyaltyStat">
                <span>{t('pages.adminLoyalty.pointsColumn')}</span>
                <strong data-testid="admin-loyalty-points-balance">{loyaltyData.account.pointsBalance}</strong>
              </div>
              <div className="user-management-page__loyaltyStat">
                <span>{t('pages.adminLoyalty.lifetimePointsColumn')}</span>
                <strong>{loyaltyData.account.lifetimePoints}</strong>
              </div>
              <div className="user-management-page__loyaltyStat">
                <span>{t('pages.adminLoyalty.lifetimeSpend')}</span>
                <strong className="commerce-money" data-testid="admin-loyalty-lifetime-spend">
                  {formatMoney(Number(loyaltyData.account.lifetimeSpend || 0))}
                </strong>
              </div>
            </div>
          ) : null}

          <section className="user-management-page__loyaltySection">
            <div className="user-management-page__loyaltySectionHeader">
              <Title level={5}>{t('pages.adminLoyalty.adjustTitle')}</Title>
            </div>
            {canAdjustLoyalty ? (
              <Form
                form={loyaltyForm}
                layout="vertical"
                className="user-management-page__loyaltyAdjustForm"
                onValuesChange={() => { loyaltyAdjustKeyRef.current = ''; }}
              >
                <div className="user-management-page__loyaltyAdjustGrid">
                  <Form.Item
                    name="pointsDelta"
                    label={t('pages.adminLoyalty.pointsDeltaLabel')}
                    rules={[
                      {
                        validator: async (_, value) => {
                          if (value === null || value === undefined || value === '') {
                            throw new Error(t('pages.adminLoyalty.pointsDeltaRequired'));
                          }
                          const parsed = Number(value);
                          if (!Number.isInteger(parsed) || parsed === 0) {
                            throw new Error(t('pages.adminLoyalty.pointsDeltaRequired'));
                          }
                        },
                      },
                    ]}
                  >
                    <ShopInputNumber
                      precision={0}
                      placeholder="100"
                      aria-label={`${loyaltyModalTitle}: ${t('pages.adminLoyalty.pointsDeltaLabel')}`}
                      title={`${loyaltyModalTitle}: ${t('pages.adminLoyalty.pointsDeltaLabel')}`}
                    />
                  </Form.Item>
                  <Form.Item
                    name="reason"
                    label={t('pages.adminLoyalty.reasonLabel')}
                    rules={[
                      {
                        validator: async (_, value) => {
                          if (!String(value || '').trim()) {
                            throw new Error(t('pages.adminLoyalty.reasonRequired'));
                          }
                        },
                      },
                    ]}
                  >
                    <ShopInput
                      maxLength={200}
                      showCount
                      placeholder={t('pages.adminLoyalty.reasonPlaceholder')}
                      aria-label={`${loyaltyModalTitle}: ${t('pages.adminLoyalty.reasonLabel')}`}
                      title={`${loyaltyModalTitle}: ${t('pages.adminLoyalty.reasonLabel')}`}
                    />
                  </Form.Item>
                </div>
                <ShopButton
                  type="primary"
                  loading={loyaltyAdjusting}
                  disabled={loyaltyLoading || loyaltyAdjusting}
                  onClick={() => { void handleLoyaltyAdjust(); }}
                >
                  {t('pages.adminLoyalty.adjustSubmit')}
                </ShopButton>
              </Form>
            ) : (
              <ShopAlert
                type="info"
                showIcon
                data-testid="loyalty-no-adjust-permission"
                message={t('pages.adminLoyalty.noAdjustPermission')}
              />
            )}
          </section>

          <section className="user-management-page__loyaltySection">
            <div className="user-management-page__loyaltySectionHeader">
              <Title level={5}>{t('pages.adminLoyalty.ledgerTitle')}</Title>
              {loyaltyTarget ? (
                <ShopButton
                  size="small"
                  icon={<ReloadOutlined />}
                  loading={loyaltyLoading}
                  onClick={() => { void loadUserLoyalty(loyaltyTarget.id, loyaltyLedgerPage); }}
                >
                  {t('common.refresh')}
                </ShopButton>
              ) : null}
            </div>
            <Table
              rowKey="id"
              size="small"
              bordered
              loading={loyaltyLoading}
              dataSource={loyaltyData?.ledger?.items || []}
              locale={{ emptyText: t('pages.adminLoyalty.ledgerEmpty') }}
              scroll={{ x: 560 }}
              pagination={{
                current: loyaltyLedgerPage,
                pageSize: LOYALTY_LEDGER_PAGE_SIZE,
                total: loyaltyData?.ledger?.total || 0,
                hideOnSinglePage: true,
                onChange: (nextPage) => {
                  if (loyaltyTarget) {
                    void loadUserLoyalty(loyaltyTarget.id, nextPage);
                  }
                },
              }}
              columns={[
                {
                  title: t('pages.auditLogs.action'),
                  dataIndex: 'eventType',
                  key: 'eventType',
                  width: 150,
                  render: (value: string) => <ShopTag>{formatLoyaltyEventLabel(value)}</ShopTag>,
                },
                {
                  title: t('pages.adminLoyalty.pointsColumn'),
                  dataIndex: 'deltaPoints',
                  key: 'deltaPoints',
                  width: 90,
                  align: 'right' as const,
                  render: (delta: number) => (
                    <strong className={delta >= 0 ? 'user-management-page__loyaltyDelta--pos' : 'user-management-page__loyaltyDelta--neg'}>
                      {delta > 0 ? `+${delta}` : delta}
                    </strong>
                  ),
                },
                {
                  title: t('pages.adminLoyalty.balanceAfterColumn'),
                  dataIndex: 'balanceAfter',
                  key: 'balanceAfter',
                  width: 90,
                  align: 'right' as const,
                },
                {
                  title: t('pages.adminLoyalty.reasonLabel'),
                  dataIndex: 'description',
                  key: 'description',
                  render: (value: string | null | undefined, entry: AdminLoyaltyLedgerEntry) => value || entry.referenceKey || '-',
                },
                {
                  title: t('common.time'),
                  dataIndex: 'createdAt',
                  key: 'createdAt',
                  width: 150,
                  render: (value: string) => formatSafeDateTime(value, loyaltyDateLocale, '-'),
                },
              ]}
            />
          </section>
        </div>
      </ShopModal>

      <ShopConfirm
        open={Boolean(roleConfirm)}
        title={roleConfirm?.title || ''}
        description={roleConfirm?.description}
        okText={t('common.confirm')}
        cancelText={t('common.cancel')}
        confirmLoading={roleConfirmLoading}
        okButtonProps={{
          'aria-label': roleConfirm?.confirmLabel,
          title: roleConfirm?.confirmLabel,
        }}
        cancelButtonProps={{
          'aria-label': roleConfirm ? `${t('common.cancel')}: ${roleConfirm.confirmLabel}` : t('common.cancel'),
          title: roleConfirm ? `${t('common.cancel')}: ${roleConfirm.confirmLabel}` : t('common.cancel'),
        }}
        className="profile-mobile-safe-modal user-management-page__roleConfirmModal"
        closeLabel={t('common.close', { defaultValue: 'Close' })}
        onOk={submitRoleConfirm}
        onCancel={closeRoleConfirm}
      />
    </div>
  );
};

export default UserManagement;
