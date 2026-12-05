import fs from 'fs';
import path from 'path';

const pageSource = fs.readFileSync(path.resolve(__dirname, 'SeckillManagement.tsx'), 'utf8');
const styleSource = fs.readFileSync(path.resolve(__dirname, 'SeckillManagement.css'), 'utf8');

describe('SeckillManagement', () => {
  it('keeps campaign controls and validation in the admin surface', () => {
    expect(pageSource).toContain('adminApi.getSeckillCampaigns({ signal: abortController.signal })');
    expect(pageSource).toContain('const [campaignsResult, productsResult, summaryResult] = await Promise.allSettled([');
    expect(pageSource).toContain('adminApi.getSeckillSummary({ signal: abortController.signal })');
    expect(pageSource).toContain("reportNonBlockingError('SeckillManagement.loadProducts', productsResult.reason);");
    expect(pageSource).toContain('adminApi.createSeckillCampaign(payload)');
    expect(pageSource).toContain('adminApi.updateSeckillCampaign(editing.id, payload)');
    expect(pageSource).toContain('validateItems');
    expect(pageSource).toContain('admin-seckill__items');
  });

  it('cancels campaign and product option reads on refresh or unmount and supports debounced remote product search', () => {
    expect(pageSource).toContain('const dataAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('dataAbortRef.current?.abort();');
    expect(pageSource).toContain('adminApi.getProducts({ page: 0, size: 50 }, { signal: abortController.signal })');
    expect(pageSource).toContain('{ keyword: trimmedKeyword, page: 0, size: 50 }');
    expect(pageSource).toContain('handleProductSearchChange');
    expect(pageSource).toContain('knownProductsById');
    expect(pageSource).toContain('defaultProductsRef');
    expect(pageSource).toContain('productSearchFilteredRef');
    expect(pageSource).not.toContain('adminApi.getProducts({ page: 1, size: 500 }');
    expect(pageSource).toContain('mountedRef.current = false;');
  });

  it('wires RBAC-gated delete for unused DRAFT campaigns', () => {
    expect(pageSource).toContain('adminApi.deleteSeckillCampaign(campaign.id)');
    expect(pageSource).toContain("campaign.status === 'DRAFT' && !campaign.items.some((item) => Number(item.sold || 0) > 0)");
    expect(pageSource).toContain('const deletingRef = useRef(false);');
  });

  it('latches campaign writes and suppresses post-unmount feedback and loading cleanup', () => {
    expect(pageSource).toContain('const savingRef = useRef(false);');
    expect(pageSource).toContain('const statusUpdatingRef = useRef(false);');
    expect(pageSource).toContain('if (!mountedRef.current || savingRef.current || statusUpdatingRef.current) return;');
    expect(pageSource).toContain('savingRef.current = true;');
    expect(pageSource).toContain('if (!mountedRef.current) return;');
    expect(pageSource).toContain('savingRef.current = false;');
    expect(pageSource).toContain('if (!mountedRef.current || !campaign.id || savingRef.current || statusUpdatingRef.current) return;');
    expect(pageSource).toContain('statusUpdatingRef.current = true;');
    expect(pageSource).toContain('statusUpdatingRef.current = false;');
    expect(pageSource).toContain('if (mountedRef.current) setStatusUpdatingId(null);');
  });

  it('keeps the campaign editor usable on phone widths', () => {
    expect(styleSource).toContain('@media (max-width: 720px)');
    expect(styleSource).toContain('.admin-seckill__items {\n    grid-template-columns: 1fr;');
    expect(styleSource).toContain('.admin-seckill__formGrid,\n  .admin-seckill__draftNumbers {\n    grid-template-columns: 1fr;');
    expect(styleSource).toContain('max-height: calc(100dvh - 150px);');
    expect(styleSource).toContain('.admin-seckill .ant-btn {\n    min-height: 44px;');
  });

  it('gates seckill mutations by RBAC permissions, guards live pause with ShopPopconfirm, and uses safe formatters and image fallbacks', () => {
    expect(pageSource).toContain('SECKILL_WRITE_PERMISSION');
    expect(pageSource).toContain('SECKILL_STATUS_PERMISSION');
    expect(pageSource).toContain("import { useAdminPermissions } from '../hooks/useAdminPermissions';");
    expect(pageSource).toContain("t('common.permissionsLoadWarning')");
    expect(pageSource).toContain("t('common.retryPermissions')");
    expect(pageSource).toContain("t('pages.adminSeckill.statusPermissionHint')");
    expect(pageSource).toContain("disabled: !canUpdateSeckillStatus && editing?.status !== 'PUBLISHED'");
    expect(pageSource).toContain("disabled: !canUpdateSeckillStatus && editing?.status !== 'PAUSED'");
    expect(pageSource).toContain('status: canUpdateSeckillStatus ? values.status : lockedStatus');
    expect(pageSource).toContain('<ShopPopconfirm');
    expect(pageSource).toContain("title={t('pages.adminSeckill.pauseConfirm')}");
    expect(pageSource).toContain("title={t('pages.adminSeckill.publishConfirm')}");
    expect(pageSource).toContain('<PageError');
    expect(pageSource).toContain("t('pages.adminSeckill.loadErrorTitle')");
    expect(pageSource).toContain("t('pages.adminSeckill.endAfterStart')");
    expect(pageSource).toContain("closeLabel={t('pages.adminSeckill.closeModal')}");
    expect(pageSource).toContain('profile-mobile-safe-modal admin-seckill__editor');
    expect(pageSource).toContain('danger: true');
    expect(pageSource).toContain('formatMoney(item.seckillPrice)');
    expect(pageSource).toContain('formatSafeDateTime(value, dateLocale, \'-\')');
    expect(pageSource).toContain('resolveProductImage(item.imageUrl)');
    expect(pageSource).toContain('productImageFallback');
    expect(pageSource).toContain('role="status" aria-live="polite" aria-busy="true"');
    expect(pageSource).toContain("import { BASE_CURRENCY } from '../utils/market';");
    expect(pageSource).toContain('prefix={BASE_CURRENCY}');
    expect(pageSource).toContain("t('pages.adminSeckill.baseMxnInputHint')");
  });

  it('disables campaign Edit, Pause, Publish, and Delete buttons while another status update or delete is in flight', () => {
    expect(pageSource.match(/statusUpdatingId !== null \|\| deletingId !== null/g)?.length).toBeGreaterThanOrEqual(7);
  });
});
