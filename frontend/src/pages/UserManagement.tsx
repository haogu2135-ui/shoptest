import {
  useNavigate, useSearchParams } from 'react-router-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table, Form } from 'antd';
import ShopInput, { ShopTextArea } from '../components/ShopInput';
import ShopPopconfirm from '../components/ShopPopconfirm';
import ShopSelect from '../components/ShopSelect';
import ShopModal from '../components/ShopModal';
import ShopConfirm from '../components/ShopConfirm';
import { DeleteOutlined, SafetyCertificateOutlined, EditOutlined } from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { createApiAbortController, userApi } from '../api';
import { adminApi } from '../api/admin';
import type {
  AdminRole,
  CustomerRfmCustomerItem,
  CustomerRfmSegmentName,
  CustomerSegmentsResponse,
  User,
  UserAdminSummary,
} from '../types';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import {
  LOYALTY_ADJUST_PERMISSION,
  USERS_DELETE_PERMISSION,
  USERS_EXPORT_PERMISSION,
  USERS_STATUS_PERMISSION,
  USERS_WRITE_PERMISSION,
  getEffectiveRole,
  isAdminRole,
  normalizeRole,
  roleColor,
  roleLabelKey,
} from '../utils/roles';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useDebounce } from '../hooks/useDebounce';
import { hasStoredValue } from '../utils/safeStorage';
import AdminUserLoyaltyModal from '../components/AdminUserLoyaltyModal';
import PageError from '../components/PageError';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { formatSafeDateTime } from '../utils/dateFormat';
import { buildPaginationItemRender } from '../utils/paginationLabels';
import { downloadBlob } from '../utils/adminDownload';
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
const mobilePopupClassNames = { popup: { root: 'shop-mobile-popup-layer' } };
const userAdminTableCell = (label: string): React.TdHTMLAttributes<HTMLElement> & Record<'data-label', string> => ({
  'data-label': label,
});

type UserProfileFormValues = {
  email?: string;
  phone?: string;
  address?: string;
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

const RFM_SEGMENTS: CustomerRfmSegmentName[] = [
  'CHAMPIONS',
  'LOYAL',
  'AT_RISK',
  'NEW_CUSTOMERS',
  'HIBERNATING',
];

const RFM_SEGMENT_LABEL_KEYS: Record<CustomerRfmSegmentName, string> = {
  CHAMPIONS: 'pages.adminUsers.rfmChampions',
  LOYAL: 'pages.adminUsers.rfmLoyal',
  AT_RISK: 'pages.adminUsers.rfmAtRisk',
  NEW_CUSTOMERS: 'pages.adminUsers.rfmNewCustomers',
  HIBERNATING: 'pages.adminUsers.rfmHibernating',
};

const RFM_SEGMENT_COLORS: Record<string, string> = {
  CHAMPIONS: 'gold',
  LOYAL: 'green',
  AT_RISK: 'volcano',
  NEW_CUSTOMERS: 'blue',
  HIBERNATING: 'default',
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
  const {
    error: permissionsError,
    reloadPermissions,
    hasPermission,
    isSuperAdmin,
  } = useAdminPermissions();
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [profileSubmitting, setProfileSubmitting] = useState(false);
  const [loyaltyTarget, setLoyaltyTarget] = useState<User | null>(null);
  const [roleConfirm, setRoleConfirm] = useState<{
    userId: number;
    nextRoleCode: string;
    title: string;
    description: string;
    confirmLabel: string;
  } | null>(null);
  const [roleConfirmLoading, setRoleConfirmLoading] = useState(false);
  const [pageState, setPageState] = useState({ page: 1, size: DEFAULT_USER_PAGE_SIZE, total: 0 });
  const [selectedRfmSegment, setSelectedRfmSegment] = useState<CustomerRfmSegmentName | 'ALL'>('ALL');
  const [rfmData, setRfmData] = useState<CustomerSegmentsResponse | null>(null);
  const [rfmLoading, setRfmLoading] = useState(false);
  const fetchUsersRequestSeqRef = useRef(0);
  const fetchUsersAbortRef = useRef<AbortController | null>(null);
  const rfmRequestSeqRef = useRef(0);
  const rfmAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const roleAssignLockRef = useRef(false);
  const statusToggleLockRef = useRef(false);
  const deleteUserLockRef = useRef(false);
  const exportingLockRef = useRef(false);
  const profileSubmitLockRef = useRef(false);
  // Filter edits refetch from page 1, but the operator's chosen page size must
  // survive that reset rather than snapping back to the default.
  const pageSizeRef = useRef(DEFAULT_USER_PAGE_SIZE);
  const [profileForm] = Form.useForm<UserProfileFormValues>();
  const canManageRoles = isSuperAdmin;
  const canWriteUsers = hasPermission(USERS_WRITE_PERMISSION);
  const canChangeUserStatus = hasPermission(USERS_STATUS_PERMISSION);
  const canDeleteUsers = hasPermission(USERS_DELETE_PERMISSION);
  const canExportUsers = hasPermission(USERS_EXPORT_PERMISSION);
  const canAdjustLoyalty = hasPermission(LOYALTY_ADJUST_PERMISSION);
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
      rfmRequestSeqRef.current += 1;
      rfmAbortRef.current?.abort();
      rfmAbortRef.current = null;
      roleAssignLockRef.current = false;
      statusToggleLockRef.current = false;
      deleteUserLockRef.current = false;
      exportingLockRef.current = false;
      profileSubmitLockRef.current = false;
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
    if (typeof adminApi.getCustomerSegments !== 'function') return;
    const requestSeq = rfmRequestSeqRef.current + 1;
    rfmRequestSeqRef.current = requestSeq;
    rfmAbortRef.current?.abort();
    const abortController = createApiAbortController();
    rfmAbortRef.current = abortController;
    setRfmLoading(true);
    const request = adminApi.getCustomerSegments(
      {
        days: 90,
        segment: selectedRfmSegment === 'ALL' ? undefined : selectedRfmSegment,
        limit: 50,
      },
      { signal: abortController.signal },
    );
    if (!request || typeof request.then !== 'function') {
      setRfmLoading(false);
      return;
    }
    request
      .then((res) => {
        if (!mountedRef.current || abortController.signal.aborted || rfmRequestSeqRef.current !== requestSeq) return;
        if (res?.data) {
          setRfmData(res.data);
        }
      })
      .catch((error: unknown) => {
        if (!mountedRef.current || abortController.signal.aborted || rfmRequestSeqRef.current !== requestSeq) return;
        reportNonBlockingError('UserManagement.fetchCustomerSegments', error);
      })
      .finally(() => {
        if (rfmAbortRef.current === abortController) {
          rfmAbortRef.current = null;
        }
        if (mountedRef.current && rfmRequestSeqRef.current === requestSeq) {
          setRfmLoading(false);
        }
      });
    return () => {
      abortController.abort();
    };
  }, [selectedRfmSegment]);

  useEffect(() => {
    if (!hasStoredValue('token')) return;
    let disposed = false;
    const abortController = createApiAbortController();
    userApi.getProfile({ signal: abortController.signal })
      .then((res) => {
        if (disposed || abortController.signal.aborted) return;
        setCurrentUserId(Number(res.data.id || 0));
      })
      .catch(() => {
        if (disposed || abortController.signal.aborted) return;
        setCurrentUserId(0);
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
    if (!mountedRef.current || roleAssignLockRef.current) return;
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    roleAssignLockRef.current = true;
    try {
      await adminApi.assignUserRole(userId, roleCode);
      if (!mountedRef.current) return;
      message.success(t('pages.adminUsers.roleUpdated'));
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('messages.updateFailed'), language));
    } finally {
      roleAssignLockRef.current = false;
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
    if (roleConfirmLoading || roleAssignLockRef.current) return;
    setRoleConfirm(null);
  };

  const submitRoleConfirm = async () => {
    if (!mountedRef.current || !roleConfirm || roleAssignLockRef.current) return;
    setRoleConfirmLoading(true);
    try {
      await handleRoleCodeChange(roleConfirm.userId, roleConfirm.nextRoleCode);
      if (mountedRef.current) {
        setRoleConfirm(null);
      }
    } finally {
      if (mountedRef.current) {
        setRoleConfirmLoading(false);
      }
    }
  };

  const handleExport = async () => {
    if (!mountedRef.current || exportingLockRef.current) return;
    if (!canExportUsers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    exportingLockRef.current = true;
    setExporting(true);
    try {
      const res = await adminApi.exportUsers({ keyword: debouncedKeyword || undefined, role: roleFilter, status: statusFilter });
      if (!mountedRef.current) return;
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      downloadBlob(blob, 'admin-users.csv');
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.adminUsers.exportFailed'), language));
    } finally {
      exportingLockRef.current = false;
      if (mountedRef.current) {
        setExporting(false);
      }
    }
  };

  const handleToggleStatus = async (user: User) => {
    if (!mountedRef.current || statusToggleLockRef.current) return;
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
    statusToggleLockRef.current = true;
    try {
      if (typeof adminApi.updateUserStatus === 'function') {
        await adminApi.updateUserStatus(user.id, newStatus);
      } else {
        await adminApi.updateUser(user.id, { status: newStatus });
      }
      if (!mountedRef.current) return;
      message.success(newStatus === 'BANNED' ? t('pages.adminUsers.banned') : t('pages.adminUsers.unbanned'));
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('messages.operationFailed'), language));
    } finally {
      statusToggleLockRef.current = false;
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
    if (!mountedRef.current || profileSubmitLockRef.current || !editingUser) return;
    if (!canWriteUsers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    profileSubmitLockRef.current = true;
    try {
      const values = await profileForm.validateFields();
      if (!mountedRef.current) return;
      setProfileSubmitting(true);
      await adminApi.updateUser(editingUser.id, {
        address: values.address?.trim() || '',
      });
      if (!mountedRef.current) return;
      message.success(t('pages.adminUsers.profileUpdated'));
      setEditingUser(null);
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (isFormValidationError(error)) return;
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('messages.updateFailed'), language));
    } finally {
      profileSubmitLockRef.current = false;
      if (mountedRef.current) {
        setProfileSubmitting(false);
      }
    }
  };

  const closeProfileModal = () => {
    if (profileSubmitting || profileSubmitLockRef.current) return;
    setEditingUser(null);
    profileForm.resetFields();
  };

  const openLoyaltyModal = (user: User) => {
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    setLoyaltyTarget(user);
  };

  const closeLoyaltyModal = useCallback(() => {
    setLoyaltyTarget(null);
  }, []);

  const loyaltyModalUser = useMemo(() => (
    loyaltyTarget
      ? {
          id: loyaltyTarget.id,
          username: loyaltyTarget.username || loyaltyTarget.email || `#${loyaltyTarget.id}`,
        }
      : null
  ), [loyaltyTarget]);

  const handleDelete = async (id: number) => {
    if (!mountedRef.current || deleteUserLockRef.current) return;
    if (!canDeleteUsers) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (userActionDisabled) {
      message.warning(userActionUnavailableMessage);
      return;
    }
    deleteUserLockRef.current = true;
    try {
      await adminApi.deleteUser(id);
      if (!mountedRef.current) return;
      message.success(t('messages.deleteSuccess'));
      fetchUsers(pageState.page, pageState.size);
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('messages.deleteFailed'), language));
    } finally {
      deleteUserLockRef.current = false;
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
                icon={<ShopIcon path={SI.gift}  />}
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
                icon={normalizedStatus === 'ACTIVE' ? <ShopIcon path={SI.stop}  /> : <ShopIcon path={SI.checkCircle}  />}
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
      {permissionsError ? (
        <ShopAlert
          className="user-management-page__alert"
          type="warning"
          showIcon
          message={t('common.permissionsLoadWarning')}
          action={(
            <ShopButton size="small" onClick={() => { void reloadPermissions(); }}>
              {t('common.retryPermissions')}
            </ShopButton>
          )}
        />
      ) : null}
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
            prefix={<ShopIcon path={SI.search}  />}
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
          <ShopButton onClick={() => fetchUsers(1, pageState.size, keyword.trim())} type="primary" icon={<ShopIcon path={SI.search}  />} disabled={userActionDisabled} aria-label={searchActionLabel} title={searchActionLabel}>{t('common.search')}</ShopButton>
          {canExportUsers ? (
            <ShopButton onClick={handleExport} icon={<ShopIcon path={SI.download}  />} loading={exporting} disabled={userActionDisabled} aria-label={exportActionLabel} title={exportActionLabel}>{t('pages.adminUsers.export')}</ShopButton>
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
            <ShopIcon path={SI.team}  />
            <strong>{userHealth.activeUsers}</strong>
            <span>{t('pages.adminUsers.activeUsers')}</span>
          </div>
          <div className={`user-management-page__healthItem ${userHealth.admins > 2 ? 'is-risk' : ''}`} role="group" aria-label={userHealthLabels.admins} title={userHealthLabels.admins}>
            <SafetyCertificateOutlined />
            <strong>{userHealth.admins}</strong>
            <span>{t('pages.adminUsers.adminUsers')}</span>
          </div>
          <div className={`user-management-page__healthItem ${userHealth.missingEmail ? 'is-risk' : ''}`} role="group" aria-label={userHealthLabels.missingEmail} title={userHealthLabels.missingEmail}>
            <ShopIcon path={SI.mail}  />
            <strong>{userHealth.missingEmail}</strong>
            <span>{t('pages.adminUsers.missingEmail')}</span>
          </div>
          <div className={`user-management-page__healthItem ${userHealth.missingPhone ? 'is-risk' : ''}`} role="group" aria-label={userHealthLabels.missingPhone} title={userHealthLabels.missingPhone}>
            <ShopIcon path={SI.phone} />
            <strong>{userHealth.missingPhone}</strong>
            <span>{t('pages.adminUsers.missingPhone')}</span>
          </div>
        </div>
      </section>
      {rfmData ? (
        <section
          className="admin-ops-panel"
          style={{ marginBottom: 16 }}
          aria-label={t('pages.adminUsers.rfmTitle')}
          data-testid="user-management-rfm-panel"
        >
          <div className="admin-ops-panel__header">
            <span className="admin-ops-panel__title">{t('pages.adminUsers.rfmTitle')}</span>
            <ShopSpace size="small" wrap>
              {selectedRfmSegment !== 'ALL' ? (
                <ShopButton
                  size="small"
                  onClick={() => setSelectedRfmSegment('ALL')}
                >
                  {t('pages.adminUsers.rfmClearSegment')}
                </ShopButton>
              ) : null}
              <ShopButton
                size="small"
                icon={<ShopIcon path={SI.gift}  />}
                onClick={() => navigate('/admin/coupons')}
              >
                {t('pages.adminUsers.rfmGrantCouponAction')}
              </ShopButton>
            </ShopSpace>
          </div>
          <div className="admin-ops-stats" role="group" aria-label={t('pages.adminUsers.rfmTitle')}>
            <button
              type="button"
              className="admin-ops-stats__card"
              aria-pressed={selectedRfmSegment === 'ALL'}
              style={{
                cursor: 'pointer',
                textAlign: 'left',
                ...(selectedRfmSegment === 'ALL' ? { outline: '2px solid #124734', outlineOffset: 1 } : {}),
              }}
              onClick={() => setSelectedRfmSegment('ALL')}
            >
              <span>{t('pages.adminUsers.rfmAll')}</span>
              <strong>{Number(rfmData.totalCustomers || 0)}</strong>
              <span>{`${rfmData.windowDays || 90}d`}</span>
            </button>
            {RFM_SEGMENTS.map((segmentKey) => {
              const summaryItem = rfmData.segments?.find((item) => item.segment === segmentKey);
              const isSelected = selectedRfmSegment === segmentKey;
              return (
                <button
                  key={segmentKey}
                  type="button"
                  className="admin-ops-stats__card"
                  aria-pressed={isSelected}
                  style={{
                    cursor: 'pointer',
                    textAlign: 'left',
                    ...(isSelected ? { outline: '2px solid #124734', outlineOffset: 1 } : {}),
                  }}
                  onClick={() => setSelectedRfmSegment((prev) => (prev === segmentKey ? 'ALL' : segmentKey))}
                >
                  <span>{t(RFM_SEGMENT_LABEL_KEYS[segmentKey])}</span>
                  <strong>{Number(summaryItem?.userCount || 0)}</strong>
                  <span>{`${t('pages.adminUsers.rfmAvgOrderValue')}: ${formatMoney(Number(summaryItem?.avgOrderValue || 0))}`}</span>
                </button>
              );
            })}
          </div>
          {selectedRfmSegment !== 'ALL' ? (
            <Table
              rowKey="userId"
              size="small"
              bordered
              loading={rfmLoading}
              dataSource={Array.isArray(rfmData.customers) ? rfmData.customers : []}
              className="admin-shared-card-table"
              scroll={{ x: 760 }}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              columns={[
                {
                  title: t('pages.adminUsers.username'),
                  key: 'customer',
                  onCell: () => userAdminTableCell(t('pages.adminUsers.username')),
                  render: (_: unknown, item: CustomerRfmCustomerItem) => (
                    <div>
                      <strong>{item.username || `#${item.userId}`}</strong>
                      {item.email ? <div><Text type="secondary">{item.email}</Text></div> : null}
                    </div>
                  ),
                },
                {
                  title: t('pages.adminLoyalty.manageButton'),
                  key: 'tier',
                  width: 150,
                  onCell: () => userAdminTableCell(t('pages.adminLoyalty.manageButton')),
                  render: (_: unknown, item: CustomerRfmCustomerItem) => (
                    <ShopSpace size="small" wrap>
                      <ShopTag color={RFM_SEGMENT_COLORS[item.segment] || 'default'}>{item.tier || 'BRONZE'}</ShopTag>
                      <Text type="secondary">{`${Number(item.pointsBalance || 0)} pts`}</Text>
                    </ShopSpace>
                  ),
                },
                {
                  title: t('pages.adminDashboard.orders'),
                  dataIndex: 'orderCount',
                  key: 'orderCount',
                  width: 90,
                  align: 'right' as const,
                  onCell: () => userAdminTableCell(t('pages.adminDashboard.orders')),
                  render: (count: number) => <strong>{Number(count || 0)}</strong>,
                },
                {
                  title: t('pages.adminDashboard.netRevenue'),
                  dataIndex: 'netSpend',
                  key: 'netSpend',
                  width: 130,
                  align: 'right' as const,
                  onCell: () => userAdminTableCell(t('pages.adminDashboard.netRevenue')),
                  render: (spend: number) => <strong>{formatMoney(Number(spend || 0))}</strong>,
                },
                {
                  title: t('pages.adminUsers.createdAt'),
                  dataIndex: 'daysSinceLastOrder',
                  key: 'daysSinceLastOrder',
                  width: 120,
                  align: 'right' as const,
                  onCell: () => userAdminTableCell(t('pages.adminUsers.createdAt')),
                  render: (days: number) => `${Number(days || 0)}d`,
                },
                {
                  title: t('common.actions'),
                  key: 'rfmActions',
                  width: 240,
                  onCell: () => userAdminTableCell(t('common.actions')),
                  render: (_: unknown, item: CustomerRfmCustomerItem) => {
                    const query = item.username || item.email || '';
                    return (
                      <ShopSpace size="small" wrap>
                        {query ? (
                          <ShopButton
                            size="small"
                            onClick={() => {
                              setKeyword(query);
                              void fetchUsers(1, pageSizeRef.current, query);
                            }}
                          >
                            {t('common.search')}
                          </ShopButton>
                        ) : null}
                        <ShopButton
                          size="small"
                          icon={<ShopIcon path={SI.gift}  />}
                          onClick={() => openLoyaltyModal({
                            id: item.userId,
                            username: item.username,
                            email: item.email,
                            role: 'USER',
                            status: 'ACTIVE',
                          })}
                        >
                          {t('pages.adminLoyalty.manageButton')}
                        </ShopButton>
                        <ShopButton
                          size="small"
                          onClick={() => navigate('/admin/coupons')}
                        >
                          {t('pages.adminUsers.rfmGrantCouponAction')}
                        </ShopButton>
                      </ShopSpace>
                    );
                  },
                },
              ]}
            />
          ) : null}
        </section>
      ) : null}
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
      <AdminUserLoyaltyModal
        open={Boolean(loyaltyModalUser)}
        user={loyaltyModalUser}
        canAdjust={canAdjustLoyalty}
        onClose={closeLoyaltyModal}
        testIds={{
          body: 'admin-loyalty-modal',
          pointsBalance: 'admin-loyalty-points-balance',
          lifetimeSpend: 'admin-loyalty-lifetime-spend',
          noAdjustPermission: 'loyalty-no-adjust-permission',
        }}
        formatPointsWithLocale={false}
      />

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
