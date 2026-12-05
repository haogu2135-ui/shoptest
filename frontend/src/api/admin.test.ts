const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPut = jest.fn();
const mockDelete = jest.fn();

export {};

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    create: jest.fn(() => ({
      get: mockGet,
      post: mockPost,
      put: mockPut,
      delete: mockDelete,
      request: jest.fn(),
      defaults: { baseURL: 'https://api.example.com' },
      interceptors: {
        request: { use: jest.fn() },
        response: { use: jest.fn() },
      },
    })),
  },
}));

describe('adminApi Round 9 caching, invalidation, email outbox, and inventory ledger', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockGet.mockResolvedValue({ data: {} });
    mockPost.mockResolvedValue({ data: {} });
    mockPut.mockResolvedValue({ data: {} });
    mockDelete.mockResolvedValue({ data: {} });
  });

  it('caches and deduplicates getMyPermissions and getDashboard even when AbortSignal is passed', async () => {
    let resolvePermissions: (value: unknown) => void = () => undefined;
    let resolveDashboard: (value: unknown) => void = () => undefined;
    mockGet.mockImplementation((url: string) => {
      if (url === '/admin/me/permissions') {
        return new Promise((resolve) => {
          resolvePermissions = resolve;
        });
      }
      if (url === '/admin/dashboard') {
        return new Promise((resolve) => {
          resolveDashboard = resolve;
        });
      }
      return Promise.resolve({ data: {} });
    });

    const { adminApi } = require('./admin');

    const permC1 = new AbortController();
    const permC2 = new AbortController();
    const permP1 = adminApi.getMyPermissions({ signal: permC1.signal });
    const permP2 = adminApi.getMyPermissions({ signal: permC2.signal });

    // Aborting caller 1 must reject caller 1 without canceling shared fetch for caller 2
    const permAbortExpectation = expect(permP1).rejects.toMatchObject({ name: 'AbortError' });
    permC1.abort();
    await permAbortExpectation;

    resolvePermissions({ data: { role: 'ADMIN', permissions: ['dashboard', 'alerts'] } });
    const permRes2 = await permP2;
    expect(permRes2.data.permissions).toEqual(['dashboard', 'alerts']);

    // Subsequent call with a fresh signal hits cache
    const permC3 = new AbortController();
    const permRes3 = await adminApi.getMyPermissions({ signal: permC3.signal });
    expect(permRes3.data.permissions).toEqual(['dashboard', 'alerts']);
    expect(mockGet.mock.calls.filter(([url]) => url === '/admin/me/permissions')).toHaveLength(1);

    // Same deduplication + caching for getDashboard({ days, signal })
    const dashC1 = new AbortController();
    const dashC2 = new AbortController();
    const dashP1 = adminApi.getDashboard({ days: 14, signal: dashC1.signal });
    const dashP2 = adminApi.getDashboard({ days: 14, signal: dashC2.signal });
    const dashAbortExpectation = expect(dashP1).rejects.toMatchObject({ name: 'AbortError' });
    dashC1.abort();
    await dashAbortExpectation;

    resolveDashboard({ data: { totalOrders: 42 } });
    const dashRes2 = await dashP2;
    expect(dashRes2.data.totalOrders).toBe(42);

    const dashC3 = new AbortController();
    const dashRes3 = await adminApi.getDashboard({ days: 14, signal: dashC3.signal });
    expect(dashRes3.data.totalOrders).toBe(42);
    expect(mockGet.mock.calls.filter(([url]) => url === '/admin/dashboard')).toHaveLength(1);
  });

  it('invalidates admin dashboard cache after updateOrderStatus, syncOrderPayment, refundOrder, and batchShipOrders', async () => {
    const { adminApi } = require('./admin');
    mockGet
      .mockResolvedValueOnce({ data: { totalOrders: 1 } })
      .mockResolvedValueOnce({ data: { totalOrders: 2 } })
      .mockResolvedValueOnce({ data: { totalOrders: 3 } })
      .mockResolvedValueOnce({ data: { totalOrders: 4 } })
      .mockResolvedValueOnce({ data: { totalOrders: 5 } });

    expect((await adminApi.getDashboard({ days: 7 })).data.totalOrders).toBe(1);
    await adminApi.updateOrderStatus(10, 'SHIPPED', 'TRK-1', 'DHL');
    expect((await adminApi.getDashboard({ days: 7 })).data.totalOrders).toBe(2);

    await adminApi.syncOrderPayment(20);
    expect((await adminApi.getDashboard({ days: 7 })).data.totalOrders).toBe(3);

    await adminApi.refundOrder(10, { reason: 'Damaged', restock: true });
    expect((await adminApi.getDashboard({ days: 7 })).data.totalOrders).toBe(4);

    await adminApi.batchShipOrders([10, 11], 'MX-', 'ESTAFETA');
    expect((await adminApi.getDashboard({ days: 7 })).data.totalOrders).toBe(5);
  });

  it('calls email delivery detail, batch replay, and purge endpoints with normalized payloads', async () => {
    const { adminApi } = require('./admin');
    const controller = new AbortController();

    mockGet.mockResolvedValueOnce({
      data: { id: 12, status: 'FAILED', bodyText: 'Hello', bodyTruncated: false },
    });
    mockPost.mockResolvedValueOnce({
      data: { requested: 2, replayed: 1, skipped: 1, failed: 0, results: [] },
    });
    mockDelete.mockResolvedValueOnce({
      data: { deleted: 5, olderThanDays: 45, status: 'FAILED' },
    });

    const detail = await adminApi.getEmailDeliveryDetail(12, { signal: controller.signal });
    expect(detail.data.id).toBe(12);
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/email-deliveries/12',
      expect.objectContaining({ signal: controller.signal }),
    );

    const batchRes = await adminApi.batchReplayEmailDeliveries([12, -1, 15, 12]);
    expect(batchRes.data.replayed).toBe(1);
    expect(mockPost).toHaveBeenCalledWith(
      '/admin/email-deliveries/batch-replay',
      { ids: [12, 15] },
    );

    const purgeRes = await adminApi.purgeEmailDeliveries({ olderThanDays: 45, status: 'FAILED' });
    expect(purgeRes.data.deleted).toBe(5);
    expect(mockDelete).toHaveBeenCalledWith(
      '/admin/email-deliveries/purge',
      expect.objectContaining({ params: { olderThanDays: 45, status: 'FAILED' } }),
    );
  });

  it('queries cross-SKU inventory ledger and streams CSV export metadata with blob and filename', async () => {
    const { adminApi } = require('./admin');
    const controller = new AbortController();

    mockGet.mockResolvedValueOnce({
      data: {
        items: [{ id: 1, productId: 9, productName: 'Harness', sku: 'SKU-9', eventType: 'ORDER_DEDUCT', delta: -2, stockBefore: 10, stockAfter: 8, createdAt: '2026-12-01T00:00:00' }],
        total: 1,
        page: 0,
        size: 20,
        totalPages: 1,
      },
    });
    const ledgerRes = await adminApi.getInventoryLedger(
      { eventType: ' order_deduct ', productId: 9, startAt: '2026-11-01T00:00:00', endAt: '2026-12-01T23:59:59', page: 0, size: 50 },
      { signal: controller.signal },
    );
    expect(ledgerRes.data.items).toHaveLength(1);
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/inventory/ledger',
      expect.objectContaining({
        signal: controller.signal,
        params: {
          eventType: 'ORDER_DEDUCT',
          productId: 9,
          startAt: '2026-11-01T00:00:00',
          endAt: '2026-12-01T23:59:59',
          page: 0,
          size: 50,
        },
      }),
    );

    const csvBlob = new Blob(['ID,ProductId\r\n1,9\r\n'], { type: 'text/csv;charset=utf-8;' });
    mockGet.mockResolvedValueOnce({
      data: csvBlob,
      headers: {
        'content-disposition': 'attachment; filename="inventory-ledger-export.csv"',
        'x-export-row-count': '5000',
        'x-export-truncated': 'true',
      },
    });
    const exportRes = await adminApi.exportInventoryLedgerCsv({ eventType: 'refund', productId: 9 });
    expect(exportRes.blob).toBe(csvBlob);
    expect(exportRes.filename).toBe('inventory-ledger-export.csv');
    expect(exportRes.rowCount).toBe(5000);
    expect(exportRes.truncated).toBe(true);
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/inventory/ledger/export',
      expect.objectContaining({
        responseType: 'blob',
        params: {
          eventType: 'REFUND',
          productId: 9,
          startAt: undefined,
          endAt: undefined,
        },
      }),
    );
  });

  it('calls inventory velocity forecast, forecast CSV export, return analytics, and customer RFM segments APIs', async () => {
    const { adminApi } = require('./admin');
    const controller = new AbortController();

    const forecastPayload = {
      windowDays: 30,
      targetCoverDays: 45,
      summary: {
        outOfStockCount: 1,
        criticalCount: 2,
        lowCount: 3,
        healthyCount: 10,
        overstockCount: 4,
        totalRecommendedUnits: 120,
        totalRecommendedCostEstimate: 5400,
      },
      content: [
        {
          productId: 7,
          productName: 'Dental Chews',
          brand: 'PawCo',
          categoryId: 2,
          categoryName: 'Treats',
          price: 45,
          stock: 3,
          status: 'ON_SALE',
          unitsSoldWindow: 60,
          dailyVelocity: 2,
          daysOfSupply: 1.5,
          activeStockAlerts: 4,
          riskTier: 'CRITICAL',
          recommendedReorderQty: 91,
          estimatedRestockValue: 4095,
        },
      ],
      totalElements: 1,
      totalPages: 1,
      page: 0,
      size: 20,
    };
    mockGet.mockResolvedValueOnce({ data: forecastPayload });
    const forecastRes = await adminApi.getInventoryVelocityForecast(
      { windowDays: 30, targetCoverDays: 45, riskTier: 'critical', categoryId: 2, keyword: 'chew', page: 0, size: 20 },
      { signal: controller.signal },
    );
    expect(forecastRes.data).toEqual(forecastPayload);
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/inventory/velocity-forecast',
      expect.objectContaining({
        signal: controller.signal,
        params: {
          windowDays: 30,
          targetCoverDays: 45,
          riskTier: 'CRITICAL',
          categoryId: 2,
          keyword: 'chew',
          page: 0,
          size: 20,
        },
      }),
    );

    const forecastCsvBlob = new Blob(['ProductId,RiskTier\r\n7,CRITICAL\r\n'], { type: 'text/csv;charset=utf-8;' });
    mockGet.mockResolvedValueOnce({
      data: forecastCsvBlob,
      headers: {
        'content-disposition': 'attachment; filename="inventory-velocity-forecast.csv"',
        'x-export-row-count': '12',
        'x-export-truncated': 'false',
        'x-export-total': '12',
        'x-export-returned': '12',
        'x-export-limit': '5000',
      },
    });
    const exportRes = await adminApi.exportInventoryVelocityForecastCsv({ windowDays: 14, riskTier: 'LOW' });
    expect(exportRes.blob).toBe(forecastCsvBlob);
    expect(exportRes.filename).toBe('inventory-velocity-forecast.csv');
    expect(exportRes.rowCount).toBe(12);
    expect(exportRes.truncated).toBe(false);
    expect(exportRes.total).toBe(12);
    expect(exportRes.returned).toBe(12);
    expect(exportRes.limit).toBe(5000);
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/inventory/velocity-forecast/export',
      expect.objectContaining({
        responseType: 'blob',
        params: {
          windowDays: 14,
          riskTier: 'LOW',
          keyword: undefined,
        },
      }),
    );

    const returnsPayload = {
      rangeDays: 30,
      dateRange: { startDate: '2026-11-01', endDate: '2026-11-30', days: 30 },
      totalOrders: 200,
      returnRequestedCount: 10,
      returnApprovedCount: 8,
      returnRejectedCount: 1,
      completedReturnCount: 7,
      returnRatePct: 5,
      totalRefundedAmount: 1850,
      avgHoursToApprove: 6.5,
      avgHoursToRefund: 18.2,
      topReasons: [{ reason: 'Wrong size', count: 5, sharePct: 50, refundedAmount: 950 }],
      topReturnedProducts: [{ productId: 7, productName: 'Harness', brand: 'PawCo', categoryName: 'Walking', returnedUnits: 4, soldUnits: 40, returnRatePct: 10, refundedValue: 800 }],
    };
    mockGet.mockResolvedValueOnce({ data: returnsPayload });
    const returnsRes = await adminApi.getReturnAnalytics({ startDate: '2026-11-01', endDate: '2026-11-30', limit: 15 });
    expect(returnsRes.data).toEqual(returnsPayload);
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/analytics/returns',
      expect.objectContaining({
        params: {
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          limit: 15,
        },
      }),
    );

    const segmentsPayload = {
      windowDays: 90,
      totalCustomers: 42,
      segments: [{ segment: 'CHAMPIONS', userCount: 8, sharePct: 19.05, totalNetSpend: 12000, avgOrderValue: 300, avgOrders: 5 }],
      customers: [{ userId: 3, username: 'ana', email: 'ana@shopmx.com', tier: 'GOLD', pointsBalance: 900, orderCount: 6, netSpend: 2400, lastOrderAt: '2026-11-28T12:00:00', daysSinceLastOrder: 4, segment: 'CHAMPIONS' }],
    };
    mockGet.mockResolvedValueOnce({ data: segmentsPayload });
    const segmentsRes = await adminApi.getCustomerSegments({ days: 90, segment: 'champions', limit: 25 });
    expect(segmentsRes.data).toEqual(segmentsPayload);
    expect(mockGet).toHaveBeenCalledWith(
      '/admin/analytics/customer-segments',
      expect.objectContaining({
        params: {
          days: 90,
          segment: 'CHAMPIONS',
          limit: 25,
        },
      }),
    );

    mockPut.mockResolvedValueOnce({ data: { id: 19, status: 'INACTIVE' } });
    const statusRes = await adminApi.updateCouponStatus(19, 'INACTIVE');
    expect(statusRes.data).toEqual({ id: 19, status: 'INACTIVE' });
    expect(mockPut).toHaveBeenCalledWith('/admin/coupons/19/status', { status: 'INACTIVE' });

    mockPut.mockResolvedValueOnce({ data: { id: 52, status: 'BANNED' } });
    const userStatusRes = await adminApi.updateUserStatus(52, 'BANNED');
    expect(userStatusRes.data).toEqual({ id: 52, status: 'BANNED' });
    expect(mockPut).toHaveBeenCalledWith('/admin/users/52/status', { status: 'BANNED' });

    mockPut.mockResolvedValueOnce({
      data: {
        id: 101,
        mode: 'INCREASE',
        amount: 7,
        stock: 10,
        status: 'ON_SALE',
        product: { id: 101, name: 'Salmon Kibble 5kg', stock: 10, status: 'ON_SALE' },
      },
    });
    const stockRes = await adminApi.adjustProductStock(101, { mode: 'INCREASE', amount: 7 });
    expect(stockRes.data.stock).toBe(10);
    expect(mockPut).toHaveBeenCalledWith('/admin/products/101/stock', { mode: 'INCREASE', amount: 7 });

    mockGet.mockResolvedValueOnce({
      data: { totalProducts: 20, activeProducts: 15, inactiveProducts: 3, pendingProducts: 2, featuredProducts: 5, lowStockProducts: 4, outOfStockProducts: 1 },
    });
    const catalogSummaryRes = await adminApi.getProductCatalogSummary();
    expect(catalogSummaryRes.data.featuredProducts).toBe(5);
    expect(mockGet).toHaveBeenCalledWith('/admin/products/summary', {});

    mockPut.mockResolvedValueOnce({ data: { id: 101, featured: true, product: { id: 101, isFeatured: true } } });
    const featuredRes = await adminApi.updateProductFeatured(101, true);
    expect(featuredRes.data.featured).toBe(true);
    expect(mockPut).toHaveBeenCalledWith('/admin/products/101/featured', { featured: true });

    mockPost.mockResolvedValueOnce({ data: { mode: 'SET_STATUS', updatedCount: 2, requestedCount: 2, updatedIds: [101, 102], failedIds: [], max: 100 } });
    await adminApi.batchUpdateProducts({ productIds: [101, 102], mode: 'SET_STATUS', value: 'ON_SALE' });
    expect(mockPost).toHaveBeenCalledWith('/admin/products/batch-update', { productIds: [101, 102], mode: 'SET_STATUS', value: 'ON_SALE' });

    mockGet.mockResolvedValueOnce({
      data: new Blob(['metric,value\n'], { type: 'text/csv' }),
      headers: { 'x-export-truncated': 'false', 'x-export-returned': '1', 'x-export-limit': '5000' },
    });
    await adminApi.exportAnalyticsCsv({ report: 'returns', days: 30 });
    expect(mockGet).toHaveBeenCalledWith('/admin/analytics/export', {
      params: { report: 'returns', days: 30 },
      responseType: 'blob',
    });

    mockGet.mockResolvedValueOnce({
      data: new Blob(['id,rating\n1,5\n'], { type: 'text/csv' }),
      headers: { 'x-export-row-count': '1', 'x-export-truncated': 'false' },
    });
    const reviewsCsvRes = await adminApi.exportReviewsCsv({ status: 'approved', search: 'cat', quick: 'reported' });
    expect(reviewsCsvRes.rowCount).toBe(1);
    expect(mockGet).toHaveBeenCalledWith('/admin/reviews/export', {
      params: { status: 'APPROVED', search: 'cat', quick: 'REPORTED' },
      responseType: 'blob',
    });

    mockPut.mockResolvedValueOnce({ data: { id: 12, status: 'INACTIVE' } });
    await adminApi.updateAnnouncementStatus(12, 'inactive');
    expect(mockPut).toHaveBeenCalledWith('/admin/announcements/12/status', { status: 'INACTIVE' });

    mockPost.mockResolvedValueOnce({ data: { requested: 2, updated: 2, failed: 0, max: 100, status: 'ACTIVE' } });
    await adminApi.batchUpdateAnnouncementStatus([12, 13], 'active');
    expect(mockPost).toHaveBeenCalledWith('/admin/announcements/batch-status', { ids: [12, 13], status: 'ACTIVE' });

    mockPut.mockResolvedValueOnce({ data: { id: 8, status: 'HIDDEN' } });
    await adminApi.updatePetGalleryStatus(8, 'hidden');
    expect(mockPut).toHaveBeenCalledWith('/admin/pet-gallery/8/status', { status: 'HIDDEN' });

    mockGet.mockResolvedValueOnce({ data: { ALL: 10, PENDING_SHIPMENT: 3 } });
    const orderSummaryRes = await adminApi.getOrderSummary('SO2026');
    expect(orderSummaryRes.data.PENDING_SHIPMENT).toBe(3);
    expect(mockGet).toHaveBeenCalledWith('/admin/orders/summary', { params: { search: 'SO2026' } });

    mockGet.mockResolvedValueOnce({ data: { totalBrands: 6, activeBrands: 5, inactiveBrands: 1, brandsWithProducts: 4 } });
    const brandSummaryRes = await adminApi.getBrandSummary();
    expect(brandSummaryRes.data.brandsWithProducts).toBe(4);
    expect(mockGet).toHaveBeenLastCalledWith('/admin/brands/summary', {});

    mockPut.mockResolvedValueOnce({ data: { id: 5, name: 'PawTech', status: 'INACTIVE' } });
    await adminApi.updateBrandStatus(5, 'INACTIVE');
    expect(mockPut).toHaveBeenLastCalledWith('/admin/brands/5/status', { status: 'INACTIVE' }, {});

    mockGet.mockResolvedValueOnce({ data: { totalCategories: 8, rootCategories: 3, childCategories: 5, maxDepth: 3, categoriesWithProducts: 6 } });
    const categorySummaryRes = await adminApi.getCategorySummary();
    expect(categorySummaryRes.data.maxDepth).toBe(3);
    expect(mockGet).toHaveBeenLastCalledWith('/admin/categories/summary', {});

    mockGet.mockResolvedValueOnce({ data: { pagePermissions: ['dashboard'], actionPermissions: [], allPermissions: ['dashboard'], superAdminOnlyPermissions: ['permissions'] } });
    const rolePermRes = await adminApi.getRolePermissions();
    expect(rolePermRes.data.allPermissions).toEqual(['dashboard']);
    expect(mockGet).toHaveBeenLastCalledWith('/admin/roles/permissions', {});
  });
});
