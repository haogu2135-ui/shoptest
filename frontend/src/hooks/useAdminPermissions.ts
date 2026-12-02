import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import { getApiErrorMessage } from '../utils/apiError';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { getEffectiveRole, hasAdminPermission, isSuperAdminRole } from '../utils/roles';
import { getLocalStorageItem } from '../utils/safeStorage';

export const ADMIN_PERMISSIONS_UPDATED_EVENT = 'shop:admin-permissions-updated';

export interface AdminPermissionsContextValue {
  role: string;
  permissions: string[];
  loaded: boolean;
  error: string | null;
  reloadPermissions: () => Promise<void>;
}

export interface UseAdminPermissionsResult extends AdminPermissionsContextValue {
  hasPermission: (permission: string) => boolean;
  isSuperAdmin: boolean;
}

const isAdminPermissionsContext = (value: unknown): value is AdminPermissionsContextValue => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AdminPermissionsContextValue>;
  return (
    typeof candidate.role === 'string'
    && Array.isArray(candidate.permissions)
    && typeof candidate.loaded === 'boolean'
    && (candidate.error === null || typeof candidate.error === 'string')
    && typeof candidate.reloadPermissions === 'function'
  );
};

export const useAdminPermissions = (): UseAdminPermissionsResult => {
  const rawOutletContext = useOutletContext<unknown>();
  const outletContext = isAdminPermissionsContext(rawOutletContext) ? rawOutletContext : null;
  const hasOutletContext = outletContext !== null;

  const [standaloneRole, setStandaloneRole] = useState<string>(() => getLocalStorageItem('role') || '');
  const [standalonePermissions, setStandalonePermissions] = useState<string[]>([]);
  const [standaloneLoaded, setStandaloneLoaded] = useState<boolean>(false);
  const [standaloneError, setStandaloneError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const loadStandalonePermissions = useCallback(async (bypassCache = false) => {
    if (hasOutletContext) return;
    if (typeof adminApi?.getMyPermissions !== 'function') {
      if (mountedRef.current) {
        setStandaloneLoaded(true);
      }
      return;
    }

    const requestSeq = requestSeqRef.current + 1;
    requestSeqRef.current = requestSeq;
    abortRef.current?.abort();
    const abortController = createApiAbortController();
    abortRef.current = abortController;

    const isCurrent = () => (
      mountedRef.current
      && requestSeqRef.current === requestSeq
      && abortRef.current === abortController
      && !abortController.signal.aborted
    );

    try {
      const response = await adminApi.getMyPermissions({
        signal: abortController.signal,
        ...(bypassCache ? { bypassCache: true } : {}),
      });
      if (!isCurrent()) return;
      const nextRole = getEffectiveRole(response?.data?.role, response?.data?.roleCode);
      const nextPermissions = Array.isArray(response?.data?.permissions)
        ? response.data.permissions
        : [];
      setStandaloneRole(nextRole);
      setStandalonePermissions(nextPermissions);
      setStandaloneError(null);
      setStandaloneLoaded(true);
    } catch (error: unknown) {
      if (!isCurrent()) return;
      reportNonBlockingError('useAdminPermissions.loadStandalonePermissions', error);
      setStandaloneError(getApiErrorMessage(error, 'Failed to load admin permissions'));
      setStandaloneLoaded(true);
    } finally {
      if (abortRef.current === abortController) {
        abortRef.current = null;
      }
    }
  }, [hasOutletContext]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (hasOutletContext) return;
    void loadStandalonePermissions(false);
    const handlePermissionsUpdated = () => {
      void loadStandalonePermissions(true);
    };
    window.addEventListener(ADMIN_PERMISSIONS_UPDATED_EVENT, handlePermissionsUpdated);
    return () => {
      window.removeEventListener(ADMIN_PERMISSIONS_UPDATED_EVENT, handlePermissionsUpdated);
    };
  }, [hasOutletContext, loadStandalonePermissions]);

  const reloadStandalonePermissions = useCallback(
    () => loadStandalonePermissions(true),
    [loadStandalonePermissions],
  );

  const role = outletContext ? outletContext.role : standaloneRole;
  const permissions = outletContext ? outletContext.permissions : standalonePermissions;
  const loaded = outletContext ? outletContext.loaded : standaloneLoaded;
  const error = outletContext ? outletContext.error : standaloneError;
  const reloadPermissions = outletContext ? outletContext.reloadPermissions : reloadStandalonePermissions;

  const hasPermission = useCallback(
    (permission: string) => hasAdminPermission(permissions, role, permission),
    [permissions, role],
  );
  const isSuperAdmin = useMemo(() => isSuperAdminRole(role), [role]);

  return {
    role,
    permissions,
    loaded,
    error,
    reloadPermissions,
    hasPermission,
    isSuperAdmin,
  };
};

export default useAdminPermissions;
