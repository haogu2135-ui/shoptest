import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import fs from 'fs';
import path from 'path';
import message from '../components/ShopMessage';

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../api/admin', () => ({
  adminApi: {
    getCoupons: jest.fn(),
    getCouponSummary: jest.fn(),
    getUsersPage: jest.fn(),
    getProducts: jest.fn(),
    getPetBirthdayCouponConfig: jest.fn(),
    getMyPermissions: jest.fn(),
    updateCoupon: jest.fn(),
  },
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value?: number | null) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../i18n', () => {
  const t = (key: string, params?: Record<string, string | number>) => {
    let label = key;
    Object.entries(params || {}).forEach(([name, value]) => {
      label = label.replace(`{${name}}`, String(value));
    });
    return label;
  };
  return {
    useLanguage: () => ({ language: 'en', t }),
  };
});

const CouponManagement = require('./CouponManagement').default as typeof import('./CouponManagement').default;
const { adminApi: mockAdminApi } = require('../api/admin');
const pageSource = fs.readFileSync(path.join(__dirname, 'CouponManagement.tsx'), 'utf8');
const appCssSource = fs.readFileSync(path.join(__dirname, '../styles/antd-theme-overrides.css'), 'utf8');

type Deferred<T> = {
  promise: Promise<T>;
  reject: (reason?: unknown) => void;
  resolve: (value: T) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let reject: Deferred<T>['reject'] = () => undefined;
  let resolve: Deferred<T>['resolve'] = () => undefined;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
};

describe('CouponManagement loader cleanup', () => {
  beforeAll(() => {
    class ResizeObserverMock {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(window, 'ResizeObserver', { writable: true, value: ResizeObserverMock });
    Object.defineProperty(global, 'ResizeObserver', { writable: true, value: ResizeObserverMock });
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: (query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: () => undefined,
          removeListener: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          dispatchEvent: () => false,
        }),
      });
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockAdminApi.getMyPermissions.mockResolvedValue({
      data: { role: 'ADMIN', roleCode: 'ADMIN', permissions: [] },
    });
  });

  it('ignores initial loader failures after unmount and avoids duplicate summary or eager user lookups', async () => {
    const couponsRequest = createDeferred<unknown>();
    const birthdayConfigRequest = createDeferred<unknown>();
    const errorSpy = jest.spyOn(message, 'error').mockImplementation(jest.fn());

    mockAdminApi.getCoupons.mockReturnValue(couponsRequest.promise);
    mockAdminApi.getPetBirthdayCouponConfig.mockReturnValue(birthdayConfigRequest.promise);

    const { unmount } = render(<MemoryRouter><CouponManagement /></MemoryRouter>);

    await waitFor(() => expect(mockAdminApi.getCoupons).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockAdminApi.getPetBirthdayCouponConfig).toHaveBeenCalledTimes(1));
    expect(mockAdminApi.getCouponSummary).not.toHaveBeenCalled();
    expect(mockAdminApi.getUsersPage).not.toHaveBeenCalled();

    const abortSignals = [
      mockAdminApi.getCoupons.mock.calls[0][1]?.signal,
      mockAdminApi.getPetBirthdayCouponConfig.mock.calls[0][0]?.signal,
    ] as AbortSignal[];
    expect(abortSignals).toHaveLength(2);
    expect(abortSignals.every((signal) => signal instanceof AbortSignal)).toBe(true);

    unmount();

    expect(abortSignals.every((signal) => signal.aborted)).toBe(true);

    await act(async () => {
      couponsRequest.reject(new Error('coupons failed'));
      birthdayConfigRequest.reject(new Error('birthday config failed'));
      await Promise.resolve();
    });

    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('populates and saves validRange via direct ShopRangePicker Form.Item binding and renders validity badges', async () => {
    mockAdminApi.getMyPermissions.mockResolvedValue({
      data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['coupons', 'coupons:write', 'coupons:grant'] },
    });
    mockAdminApi.getCoupons.mockResolvedValue({
      data: {
        items: [
          {
            id: 7,
            name: 'Spring Sale',
            code: 'SPRING10',
            couponType: 'FULL_REDUCTION',
            thresholdAmount: 100,
            reductionAmount: 15,
            scope: 'PUBLIC',
            status: 'ACTIVE',
            startAt: '2025-01-01T09:00:00',
            endAt: '2025-01-10T23:59:00',
            claimedQuantity: 3,
            totalQuantity: 50,
          },
        ],
        page: 1,
        size: 10,
        total: 1,
        totalPages: 1,
        summary: {
          activeCoupons: 1,
          publicActiveCoupons: 1,
          expiringSoonCoupons: 0,
          lowRemainingCoupons: 0,
        },
      },
    });
    mockAdminApi.getPetBirthdayCouponConfig.mockResolvedValue({
      data: {
        enabled: true,
        namePrefix: 'Birthday',
        couponType: 'FULL_REDUCTION',
        thresholdAmount: 50,
        reductionAmount: 10,
        validDays: 14,
        maxBenefitsPerUser: 1,
        totalQuantityPerCoupon: 100,
      },
    });
    mockAdminApi.updateCoupon.mockResolvedValue({ data: { id: 7 } });

    render(<MemoryRouter><CouponManagement /></MemoryRouter>);

    await screen.findByText('Spring Sale');
    expect(screen.getByText('status.EXPIRED')).toBeInTheDocument();

    const editBtn = await waitFor(() => {
      const btn = document.querySelector<HTMLButtonElement>('button[aria-label="common.edit: Spring Sale"]');
      expect(btn).not.toBeNull();
      return btn as HTMLButtonElement;
    });
    fireEvent.click(editBtn);

    const startInput = await waitFor(() => {
      const input = document.getElementById('coupon-management-valid-range-start') as HTMLInputElement | null;
      expect(input).not.toBeNull();
      expect(input?.value).toBe('2025-01-01T09:00');
      return input as HTMLInputElement;
    });
    const endInput = document.getElementById('coupon-management-valid-range-end') as HTMLInputElement;
    expect(startInput.value).toBe('2025-01-01T09:00');
    expect(endInput.value).toBe('2025-01-10T23:59');

    fireEvent.change(endInput, { target: { value: '2026-12-31T23:59' } });
    const saveBtn = document.querySelector<HTMLButtonElement>('button[aria-label="common.save: pages.adminCoupons.editCoupon: Spring Sale"]');
    expect(saveBtn).not.toBeNull();
    fireEvent.click(saveBtn as HTMLButtonElement);

    await waitFor(() => expect(mockAdminApi.updateCoupon).toHaveBeenCalledTimes(1));
    expect(mockAdminApi.updateCoupon).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        startAt: '2025-01-01T09:00:00',
        endAt: '2026-12-31T23:59:00',
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  }, 15000);

  it('performs debounced remote product search on product-scoped coupon selector beyond #200', async () => {
    mockAdminApi.getMyPermissions.mockResolvedValue({
      data: { role: 'SUPER_ADMIN', roleCode: 'SUPER_ADMIN', permissions: ['coupons', 'coupons:write'] },
    });
    mockAdminApi.getCoupons.mockResolvedValue({
      data: {
        items: [
          {
            id: 9,
            name: 'Product Deal',
            couponType: 'FULL_REDUCTION',
            thresholdAmount: 50,
            reductionAmount: 10,
            scope: 'PUBLIC',
            status: 'ACTIVE',
            applicableScope: 'PRODUCT',
            applicableProductIds: [12],
          },
        ],
        page: 1,
        size: 10,
        total: 1,
        totalPages: 1,
      },
    });
    mockAdminApi.getPetBirthdayCouponConfig.mockResolvedValue({
      data: { enabled: false, namePrefix: 'Birthday', couponType: 'FULL_REDUCTION', thresholdAmount: 50, reductionAmount: 10, validDays: 14, maxBenefitsPerUser: 1 },
    });
    mockAdminApi.getProducts
      .mockResolvedValueOnce({
        data: { items: [{ id: 12, name: 'Catnip Mouse' }], page: 0, size: 50, total: 250, totalPages: 5 },
      })
      .mockResolvedValueOnce({
        data: { items: [{ id: 255, name: 'Orthopedic Dog Bed XL' }], page: 0, size: 50, total: 1, totalPages: 1 },
      });

    render(<MemoryRouter><CouponManagement /></MemoryRouter>);

    await screen.findByText('Product Deal');
    const editBtn = await waitFor(() => {
      const btn = document.querySelector<HTMLButtonElement>('button[aria-label="common.edit: Product Deal"]');
      expect(btn).not.toBeNull();
      return btn as HTMLButtonElement;
    });
    fireEvent.click(editBtn);

    await waitFor(() => {
      expect(mockAdminApi.getProducts).toHaveBeenCalledWith(
        { keyword: undefined, page: 0, size: 50 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    const productSelectTrigger = await waitFor(() => {
      const btn = document.querySelector<HTMLButtonElement>(
        'button[aria-label="pages.adminCoupons.editCoupon: Product Deal: pages.adminCoupons.applicableProducts"]',
      );
      expect(btn).not.toBeNull();
      return btn as HTMLButtonElement;
    });
    fireEvent.click(productSelectTrigger);

    const searchBox = await screen.findByRole('searchbox');
    fireEvent.change(searchBox, { target: { value: 'Orthopedic' } });

    await act(async () => {
      await new Promise((resolve) => { setTimeout(resolve, 360); });
    });

    await waitFor(() => {
      expect(mockAdminApi.getProducts).toHaveBeenLastCalledWith(
        { keyword: 'Orthopedic', page: 0, size: 50 },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    expect(await screen.findByRole('option', { name: 'Orthopedic Dog Bed XL (#255)' })).toBeInTheDocument();
  }, 15000);
});

describe('CouponManagement mobile popup stacking guards', () => {
  it('latches coupon mutations and aborts their lifecycle work', () => {
    expect(pageSource).toContain('const mutationRef = useRef(false);');
    expect(pageSource).toContain('const mutationAbortRef = useRef<AbortController | null>(null);');
    expect(pageSource).toContain('const beginMutation = useCallback((): ApiRequestOptions | null =>');
    expect(pageSource).toContain('mutationAbortRef.current?.abort();');
    expect(pageSource).toContain('if (!mountedRef.current || requestOptions.signal?.aborted) return;');
    expect(pageSource).toContain('adminApi.createCoupon(payload, requestOptions)');
    expect(pageSource).toContain('adminApi.updateCoupon(editingCoupon.id, payload, requestOptions)');
    expect(pageSource).toContain('adminApi.deleteCoupon(id, requestOptions)');
    expect(pageSource).toContain('adminApi.grantCoupon(grantCoupon.id, grantConfirmMeta.userIds, grantMaxUsers, requestOptions)');
    expect(pageSource).toContain('adminApi.runPetBirthdayCoupons(requestOptions)');
    expect(pageSource).toContain('adminApi.updatePetBirthdayCouponConfig(payload, requestOptions)');
    expect(pageSource).toContain('if (couponSubmitting || mutationRef.current) return;');
  });

  it('keeps coupon admin error handling typed without broad any usage', () => {
    expect(pageSource).toContain('const isFormValidationError = (error: unknown): error is FormValidationError =>');
    expect(pageSource).toContain('if (isFormValidationError(error)) return;');
    expect(pageSource).toContain('} catch (error: unknown) {');
    expect(pageSource).toContain('render: (_: unknown, record: Coupon) =>');
    expect(pageSource).not.toMatch(/\bany\b/);
    expect(pageSource).not.toContain('error?.errorFields');
    expect(pageSource).not.toContain('catch (error: any)');
    expect(pageSource).not.toContain('render: (_: any, record: Coupon)');
  });

  it('uses the shared body-mounted popup layer for editor and grant modal controls', () => {
    expect(pageSource).toContain('className="profile-mobile-safe-modal coupon-management-page__editorModal"');
    expect(pageSource).toContain('className="profile-mobile-safe-modal coupon-management-page__grantModal"');
    expect(pageSource).toContain('<ShopRangePicker');
    expect(pageSource).toContain('ShopSelect');
    expect(pageSource).toContain('ShopMultiSelect');
    expect(pageSource.match(/popupClassName="shop-mobile-popup-layer"/g)?.length).toBeGreaterThanOrEqual(4);
    expect(pageSource).toContain('startId={validRangeStartInputId}');
    expect(pageSource).toContain('endId={validRangeEndInputId}');
    expect(pageSource).not.toMatch(/<DatePicker\b/);
    expect(pageSource).not.toMatch(/import \{[^}]*\bDatePicker\b[^}]*\} from 'antd'/);
    expect(pageSource).toContain('mode="multiple"');
    expect(pageSource).not.toMatch(/<Select\b/);
  });

  it('keeps shared mobile popups safe-area bounded without clobbering modal-elevated z-index or ShopPopconfirm scrims', () => {
    const popupGuardStart = appCssSource.indexOf('Body-mounted Ant Design popups');
    const popupGuardCss = appCssSource.slice(popupGuardStart);

    expect(popupGuardStart).toBeGreaterThanOrEqual(0);
    expect(popupGuardCss).toMatch(/@media \(max-width:\s*780px\)\s*\{[\s\S]*?\.shop-mobile-popup-layer:not\(\.shop-popconfirm\),[\s\S]*?\.shop-mobile-popup-layer\.ant-select-dropdown,[\s\S]*?\.shop-mobile-popup-layer\.ant-picker-dropdown\s*\{/);
    expect(popupGuardCss).not.toMatch(/\.shop-mobile-popup-layer:not\(\.shop-popconfirm\)[^}]*z-index:\s*var\(--shop-z-floating-panel\)\s*!important;/);
    expect(popupGuardCss).toMatch(/\.shop-mobile-popup-layer\.ant-select-dropdown,[\s\S]*?\.shop-mobile-popup-layer\.ant-cascader-dropdown,[\s\S]*?\.shop-mobile-popup-layer\.ant-picker-dropdown\s*\{[\s\S]*?left:\s*max\(8px,\s*env\(safe-area-inset-left,\s*0px\)\)\s*!important;[\s\S]*?right:\s*max\(8px,\s*env\(safe-area-inset-right,\s*0px\)\)\s*!important;[\s\S]*?width:\s*auto\s*!important;/);
  });

  it('exposes optional promo code column and create/edit form input normalized uppercase', () => {
    expect(pageSource).toContain("dataIndex: 'code'");
    expect(pageSource).toContain("t('pages.adminCoupons.promoCode')");
    expect(pageSource).toContain("t('pages.adminCoupons.promoCodePlaceholder')");
    expect(pageSource).toContain('name="code"');
    expect(pageSource).toContain('values.code.trim().toUpperCase()');
    expect(pageSource).toContain('coupon-management-page__codeTag');
  });

  it('wires live discount preview, applicableScope selectors, and maxClaimsPerUser into the coupon editor', () => {
    expect(pageSource).toContain('coupon-management-page__discountPreview');
    expect(pageSource).toContain("t('pages.adminCoupons.discountPreview'");
    expect(pageSource).toContain('name="applicableScope"');
    expect(pageSource).toContain('name="applicableCategoryIds"');
    expect(pageSource).toContain('name="applicableProductIds"');
    expect(pageSource).toContain("rules={[{ required: true, type: 'array', min: 1, message: t('pages.adminCoupons.applicableCategories') }]}");
    expect(pageSource).toContain("rules={[{ required: true, type: 'array', min: 1, message: t('pages.adminCoupons.applicableProducts') }]}");
    expect(pageSource).toContain('name="maxClaimsPerUser"');
    expect(pageSource).toContain('applicableScope: normalizedApplicableScope');
    expect(pageSource).toContain('maxClaimsPerUser: normalizedMaxClaims');
  });

  it('supports PRIVATE loyalty voucher scope in filter, table tag, and edit modal select', () => {
    expect(pageSource).toContain("if (normalizedScope === 'PRIVATE') return t('pages.adminCoupons.privateScope');");
    expect(pageSource).toContain("{ value: 'PRIVATE', label: t('pages.adminCoupons.privateScope') }");
    expect(pageSource).toContain("normalizedScope === 'PRIVATE' ? 'purple'");
  });

  it('enforces explicit BASE_CURRENCY (MXN) prefixes and hints on coupon amount inputs', () => {
    expect(pageSource).toContain("import { BASE_CURRENCY } from '../utils/market';");
    expect(pageSource).toContain('prefix={BASE_CURRENCY}');
    expect(pageSource).not.toContain("prefix={t('common.currencySymbol')}");
    expect(pageSource).toContain("t('pages.adminCoupons.baseMxnInputHint')");
    expect(pageSource).toContain('formatOptionalBaseMxn');
    expect(pageSource).not.toContain('formatOptionalMoney');
    expect(pageSource).toContain("import { useAdminPermissions } from '../hooks/useAdminPermissions';");
    expect(pageSource).toContain("t('common.permissionsLoadWarning')");
    expect(pageSource).toContain("t('common.retryPermissions')");
  });
});
