import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.join(__dirname, 'AdminDashboard.tsx'), 'utf8');

describe('AdminDashboard type-safety guards', () => {
  it('keeps dashboard loading and top-product table rows typed without broad any usage', () => {
    expect(source).toContain("type TopDashboardProduct = NonNullable<DashboardStats['topProducts']>[number];");
    expect(source).toContain('} catch (error: unknown) {');
    expect(source).toContain("getApiErrorMessage(error, t('pages.adminDashboard.loadFailed'), language)");
    expect(source).toContain('row: TopDashboardProduct');
    expect(source).toContain('dashboardProductName(row)');
    expect(source).not.toContain('catch (error: any)');
    expect(source).not.toContain('row: any');
    expect(source).not.toContain('as any');
  });

  it('announces the dashboard skeleton loading state as an accessible status region', () => {
    const loadingMarkupStart = source.indexOf('className="admin-dashboard__loading admin-dashboard__loading--skeleton"');
    const loadingSource = source.slice(Math.max(0, loadingMarkupStart - 120), loadingMarkupStart + 460);

    expect(loadingMarkupStart).toBeGreaterThan(-1);
    expect(loadingSource).toContain('if (loading)');
    expect(loadingSource).toContain('admin-dashboard__loading--skeleton');
    expect(loadingSource).toContain('<ShopSkeleton');
    expect(loadingSource).toContain("aria-label={`${t('pages.adminDashboard.title')}: ${t('common.loading')}`}");
    expect(source).not.toContain('<ShopSpin size="large" />');
  });

  it('keeps dashboard charts exposed with accessible image labels', () => {
    expect(source).toContain('role="img"');
    expect(source).toContain('aria-label={labels.salesTrendChart}');
    expect(source).toContain('aria-label={labels.orderStatusChart}');
    expect(source).toContain("salesTrendChart: t('pages.adminDashboard.salesTrendChart')");
    expect(source).toContain("orderStatusChart: t('pages.adminDashboard.orderStatusChart')");
    expect(source).not.toContain('AdminUserGrowthChart');
    expect(source).not.toContain('AdminRevenueChart');
  });

  it('keeps a page-level admin guard before dashboard API reads', () => {
    const effectStart = source.indexOf('const fetchStats = async () => {');
    const apiCall = source.indexOf('const res = await adminApi.getDashboard({ days: trendDays, signal: abortController.signal });', effectStart);
    const guard = source.indexOf('if (!token || !isAdminRole(user?.role)) {', effectStart);

    expect(source).toContain("import { useAuth } from '../hooks/useAuth';");
    expect(source).toContain("import { isAdminRole } from '../utils/roles';");
    expect(source).toContain("import { createApiAbortController } from '../api';");
    expect(effectStart).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(effectStart);
    expect(apiCall).toBeGreaterThan(guard);
    expect(source).toContain("setLoadError(t('adminLayout.noPermission'));");
    expect(source).toContain("navigate('/', { replace: true });");
  });

  it('cancels dashboard reads when auth state changes or the page unmounts', () => {
    expect(source).toContain('const dashboardAbortRef = useRef<AbortController | null>(null);');
    expect(source).toContain('dashboardAbortRef.current?.abort();');
    expect(source).toContain('abortController.abort();');
    expect(source).toContain('dashboardAbortRef.current !== abortController');
  });

  it('latches abandoned cart reminders with abandonedRemindLockRef and StrictMode-safe mountedRef', () => {
    expect(source).toContain('const mountedRef = useRef(true);');
    expect(source).toContain('const abandonedRemindLockRef = useRef(false);');
    expect(source).toContain('if (!mountedRef.current || abandonedRemindLockRef.current) return;');
    expect(source).toContain('abandonedRemindLockRef.current = true;');
    expect(source).toContain('abandonedRemindLockRef.current = false;');
  });
});
