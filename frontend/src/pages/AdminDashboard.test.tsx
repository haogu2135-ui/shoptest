import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { adminApi } from '../api/admin';
import { useAuth } from '../hooks/useAuth';
import message from '../components/ShopMessage';
import AdminDashboard from './AdminDashboard';

const readAdminDashboardCss = () => fs.readFileSync(path.resolve(__dirname, 'AdminDashboard.css'), 'utf8');

const mockIdleCallbacks: Array<() => void> = [];

jest.mock('../api/admin', () => ({
  adminApi: {
    getDashboard: jest.fn(),
    getMyPermissions: jest.fn(),
    getLoyaltySummary: jest.fn(),
    getAbandonedCarts: jest.fn(),
    remindAbandonedCarts: jest.fn(),
    getReturnAnalytics: jest.fn(),
    exportAnalyticsCsv: jest.fn(),
  },
}));

jest.mock('../components/ShopMessage', () => ({
  __esModule: true,
  default: {
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
  },
}));

jest.mock('../api', () => ({
  createApiAbortController: () => new AbortController(),
}));

jest.mock('../hooks/useAuth', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../hooks/useMarket', () => ({
  useMarket: () => ({
    formatMoney: (value: number) => `$${Number(value || 0).toFixed(2)}`,
  }),
}));

jest.mock('../components/SeventeenTrackWidget', () => () => <div data-testid="tracking-widget" />);

jest.mock('../i18n', () => {
  const t = (key: string, params?: Record<string, string | number>) => {
      const labels: Record<string, string> = {
        'adminLayout.dashboard': 'Dashboard',
        'common.actions': 'Actions',
        'common.amount': 'Amount',
        'common.image': 'Image',
        'common.quantity': 'Quantity',
        'common.refresh': 'Refresh',
        'common.status': 'Status',
        'common.time': 'Time',
        'common.unknown': 'Unknown',
        'common.userId': 'User ID',
        'pages.adminDashboard.actionCenterSubtitle': 'Start with risks.',
        'pages.adminDashboard.actionCenterTitle': 'Operations action center',
        'pages.adminDashboard.actionLowStock': 'Restock risk',
        'pages.adminDashboard.actionLowStockText': 'Protect best sellers.',
        'pages.adminDashboard.actionMissingTracking': 'Tracking gaps',
        'pages.adminDashboard.actionMissingTrackingText': 'Add tracking.',
        'pages.adminDashboard.actionPendingPayment': 'Payment follow-up',
        'pages.adminDashboard.actionPendingPaymentText': 'Recover pending orders.',
        'pages.adminDashboard.actionPendingShipment': 'Ship next',
        'pages.adminDashboard.actionPendingShipmentText': 'Paid orders waiting.',
        'pages.adminDashboard.actionRefunds': 'Refund watch',
        'pages.adminDashboard.actionRefundsText': `${params?.amount || '$0.00'} refunded.`,
        'pages.adminDashboard.averageOrderValue': 'Avg. order value',
        'pages.adminDashboard.commercialReadiness.afterSales': 'After-sales queue',
        'pages.adminDashboard.commercialReadiness.eyebrow': 'Go-live score',
        'pages.adminDashboard.commercialReadiness.fulfillment': 'Fulfillment gaps',
        'pages.adminDashboard.commercialReadiness.payment': 'Payment blockers',
        'pages.adminDashboard.commercialReadiness.ready': 'Ready',
        'pages.adminDashboard.commercialReadiness.risk': 'Commercial risk',
        'pages.adminDashboard.commercialReadiness.stock': 'Stock risk',
        'pages.adminDashboard.commercialReadiness.subtitle': `${params?.actions || 0} actions, ${params?.sla || 0} SLA risks.`,
        'pages.adminDashboard.commercialReadiness.title': 'Commercial readiness',
        'pages.adminDashboard.commercialReadiness.watch': 'Needs attention',
        'pages.adminDashboard.completedOrders': 'Completed orders',
        'pages.adminDashboard.conversionRate': 'Payment conversion',
        'pages.adminDashboard.loadFailed': 'Failed to load dashboard',
        'pages.adminDashboard.retryLoad': 'Retry loading dashboard',
        'pages.adminDashboard.restockAction': 'Restock',
        'pages.adminDashboard.viewOrderAction': 'View order',
        'pages.adminDashboard.returnsAnalyticsTitle': 'Return & Refund Analytics',
        'pages.adminDashboard.returnsAnalyticsSubtitle': 'Root-cause return reasons, approval SLA, and highest-return SKUs in the active period.',
        'pages.adminDashboard.returnRateLabel': 'Return rate',
        'pages.adminDashboard.avgApproveHours': 'Avg. approval SLA',
        'pages.adminDashboard.avgRefundHours': 'Avg. refund SLA',
        'pages.adminDashboard.topReturnReasons': 'Top return reasons',
        'pages.adminDashboard.topReturnedProducts': 'Highest-return products',
        'pages.adminDashboard.returnsAnalyticsEmpty': 'No return requests recorded in this period.',
        'pages.adminDashboard.inspectProductAction': 'Inspect product',
        'pages.adminDashboard.logisticsHealth': 'Logistics health',
        'pages.adminDashboard.lowStock': 'Low stock',
        'pages.adminDashboard.lowStockList': 'Low-stock products',
        'pages.adminDashboard.missingTracking': 'Missing tracking',
        'pages.adminDashboard.netRevenue': 'Net revenue',
        'pages.adminDashboard.noLowStock': 'No low-stock products',
        'pages.adminDashboard.noOrderData': 'No order data',
        'pages.adminDashboard.noTrendData': 'No trend data',
        'pages.adminDashboard.orderStatus': 'Order status',
        'pages.adminDashboard.orderStatusChart': 'Order status chart',
        'pages.adminDashboard.orderUnit': 'orders',
        'pages.adminDashboard.orders': 'Orders',
        'pages.adminDashboard.paidOrders': 'Paid orders',
        'pages.adminDashboard.paymentMethods': 'Payment methods',
        'pages.adminDashboard.paymentReturnOps.auditAction': 'Open audit logs',
        'pages.adminDashboard.paymentReturnOps.providerReadinessAction': 'Provider webhooks',
        'pages.adminDashboard.paymentReturnOps.guideText': 'Recommended order text.',
        'pages.adminDashboard.paymentReturnOps.guideTitle': 'Recommended order',
        'pages.adminDashboard.paymentReturnOps.healthReady': 'Healthy',
        'pages.adminDashboard.paymentReturnOps.healthRisk': 'Prioritize',
        'pages.adminDashboard.paymentReturnOps.healthWatch': 'Watch',
        'pages.adminDashboard.paymentReturnOps.paymentAction': 'Review payments',
        'pages.adminDashboard.paymentReturnOps.pendingPayment': 'Pending payment',
        'pages.adminDashboard.paymentReturnOps.refunded': 'Refunded',
        'pages.adminDashboard.paymentReturnOps.refunding': 'Refunding',
        'pages.adminDashboard.paymentReturnOps.returnAction': 'Open refund workbench',
        'pages.adminDashboard.paymentReturnOps.returnApproved': 'Awaiting return',
        'pages.adminDashboard.paymentReturnOps.returnRequested': 'Return review',
        'pages.adminDashboard.paymentReturnOps.returnShipped': 'Ready to refund',
        'pages.adminDashboard.paymentReturnOps.subtitle': 'Payment and return queues.',
        'pages.adminDashboard.paymentReturnOps.title': 'Payment and return operations',
        'pages.adminDashboard.pendingPayment': 'Pending payment',
        'pages.adminDashboard.products': 'Products',
        'pages.adminDashboard.recentOrders': 'Recent orders',
        'pages.adminDashboard.refundRate': 'Refund rate',
        'pages.adminDashboard.refundedAmount': 'Refunded amount',
        'pages.adminDashboard.refundedOrders': 'Refunded orders',
        'pages.adminDashboard.revenue': 'Revenue',
        'pages.adminDashboard.salesTrend': 'Last 7 days',
        'pages.adminDashboard.salesTrendChart': 'Sales trend chart',
        'pages.adminDashboard.rangeLabel': 'Trend window',
        'pages.adminDashboard.range7d': '7d',
        'pages.adminDashboard.range14d': '14d',
        'pages.adminDashboard.range30d': '30d',
        'pages.adminDashboard.rangeDaysLabel': `Last ${params?.days || 7} days`,
        'pages.adminDashboard.rangeMaxDaysError': `Custom range cannot exceed ${params?.max ?? 365} days.`,
        'pages.adminDashboard.staleDataWarning': 'Showing previous dashboard data because the latest refresh failed.',
        'pages.adminDashboard.abandonedWindowLabel': 'Inactivity window',
        'pages.adminDashboard.abandonedWindow6h': '6h+',
        'pages.adminDashboard.abandonedWindow24h': '24h+',
        'pages.adminDashboard.abandonedWindow72h': '72h+',
        'pages.adminDashboard.abandonedWindow7d': '7d+',
        'pages.adminDashboard.abandonedRemindAction': 'Send Reminders',
        'pages.adminDashboard.abandonedRemindPreview': 'Dry Run',
        'pages.adminDashboard.abandonedRemindConfirm': `Send abandoned-cart reminder emails to eligible shoppers (${params?.hours ?? 24}h+ inactive)?`,
        'pages.adminDashboard.abandonedRemindSuccess': `Sent ${params?.sent ?? 0} reminder(s) (${params?.skipped ?? 0} skipped in cooldown, ${params?.failed ?? 0} failed).`,
        'pages.adminDashboard.abandonedRemindDryRunResult': `Dry run: ${params?.eligible ?? 0} eligible of ${params?.candidates ?? 0} candidates (${params?.skipped ?? 0} in cooldown).`,
        'pages.adminDashboard.abandonedRemindFailed': 'Failed to dispatch abandoned-cart reminders',
        'pages.adminDashboard.abandonedViewInventory': 'View SKU',
        'pages.adminDashboard.loyaltyTileTitle': 'Loyalty Program',
        'pages.adminDashboard.loyaltyTileAccounts': `${params?.count ?? 0} members`,
        'pages.adminDashboard.loyaltyTileActivePoints': `${params?.points ?? 0} active pts`,
        'pages.adminDashboard.loyaltyTileManage': 'Manage Loyalty',
        'pages.adminDashboard.repeatBuyersTitle': 'Repeat buyers',
        'pages.adminDashboard.repeatBuyerRate': 'Repeat buyer rate',
        'pages.adminDashboard.uniqueBuyers': 'Unique buyers',
        'pages.adminDashboard.funnelTitle': 'Order funnel',
        'pages.adminDashboard.funnelCreated': 'Created',
        'pages.adminDashboard.funnelPaid': 'Paid',
        'pages.adminDashboard.funnelShipped': 'Shipped',
        'pages.adminDashboard.funnelCompleted': 'Completed',
        'pages.adminDashboard.funnelCancelled': 'Cancelled',
        'pages.adminDashboard.funnelRefunded': 'Refunded',
        'pages.adminDashboard.stockAlertDemandTitle': 'Restock Demand',
        'pages.adminDashboard.stockAlertDemandActive': 'Waiting',
        'pages.adminDashboard.exportCsv': 'Export CSV',
        'pages.adminDashboard.exportFullBiCsv': 'Export Full BI CSV',
        'pages.adminDashboard.exportSuccess': 'Dashboard report exported',
        'pages.adminDashboard.exportMetric': 'Metric',
        'pages.adminDashboard.exportValue': 'Value',
        'pages.adminDashboard.exportDate': 'Date',
        'pages.adminDashboard.categoryRevenueTitle': 'Category revenue',
        'pages.adminDashboard.brandRevenueTitle': 'Brand revenue',
        'pages.adminDashboard.couponRoiTitle': 'Coupon ROI',
        'pages.adminDashboard.couponRoiClaimed': 'Claimed',
        'pages.adminDashboard.couponRoiRedeemed': 'Redeemed',
        'pages.adminDashboard.couponRoiRate': 'Redemption Rate',
        'pages.adminDashboard.couponRoiRevenue': 'Attributed Revenue',
        'pages.adminDashboard.couponRoiDiscount': 'Discount Cost',
        'pages.adminDashboard.couponRoiNet': 'Net Revenue',
        'pages.adminDashboard.stockAlertDemandProduct': 'Product',
        'pages.adminDashboard.stockAlertDemandStock': 'Stock',
        'pages.adminDashboard.abandonedCartsTitle': `Abandoned Carts (${params?.hours ?? 24}h+)`,
        'pages.adminDashboard.abandonedCartsSubtitle': 'Stale cart items waiting for checkout recovery',
        'pages.adminDashboard.abandonedCartsCount': 'Abandoned Carts',
        'pages.adminDashboard.abandonedCartsItems': 'Stale Cart Units',
        'pages.adminDashboard.abandonedCartsValue': 'Potential Cart Value',
        'pages.adminDashboard.abandonedCartsEmpty': `No abandoned carts older than ${params?.hours ?? 24}h right now.`,
        'pages.adminDashboard.abandonedCartsUsers': 'Shoppers',
        'pages.adminDashboard.abandonedCartsQty': 'Cart Qty',
        'pages.adminDashboard.abandonedCartsPotential': 'Potential Revenue',
        'pages.adminDashboard.shippedOrders': 'Shipped orders',
        'pages.adminDashboard.statusBreakdown': 'Order status breakdown',
        'pages.adminDashboard.title': 'Dashboard',
        'pages.adminDashboard.topProducts': 'Top products',
        'pages.adminDashboard.trackShipment': 'Track shipment',
        'pages.adminDashboard.trackingCoverage': 'Tracking coverage',
        'pages.adminDashboard.users': 'Users',
        'pages.adminDashboard.withTracking': 'With tracking',
        'pages.inventoryAdmin.title': 'Inventory management',
        'pages.adminDashboard.operationsSla.delayedShipment': 'Delayed shipments',
        'pages.adminDashboard.operationsSla.delayedShipmentText': 'Prioritize fulfillment.',
        'pages.adminDashboard.operationsSla.healthy': 'SLA healthy',
        'pages.adminDashboard.operationsSla.refundDue': 'Refunds overdue',
        'pages.adminDashboard.operationsSla.refundDueText': 'Refund confirmation due.',
        'pages.adminDashboard.operationsSla.returnAwaitingShipment': 'Returns not shipped',
        'pages.adminDashboard.operationsSla.returnAwaitingShipmentText': 'Approved returns need shipment.',
        'pages.adminDashboard.operationsSla.risk': 'High risk',
        'pages.adminDashboard.operationsSla.stalePendingPayment': 'Stale pending payments',
        'pages.adminDashboard.operationsSla.stalePendingPaymentText': 'Review link or follow up.',
        'pages.adminDashboard.operationsSla.subtitle': 'Flags overdue work.',
        'pages.adminDashboard.operationsSla.title': 'Operations SLA risk queue',
        'pages.adminDashboard.operationsSla.watch': 'Needs follow-up',
        'pages.adminOrders.orderId': 'Order ID',
        'pages.productAdmin.productName': 'Product name',
        'pages.profile.productFallback': `Product ${params?.id || '-'}`,
        'status.CANCELLED': 'Cancelled',
        'status.COMPLETED': 'Completed',
        'status.PENDING_PAYMENT': 'Pending payment',
        'status.PENDING_SHIPMENT': 'Pending shipment',
        'status.SHIPPED': 'Shipped',
      };
      return labels[key] || (params?.defaultValue !== undefined ? String(params.defaultValue) : key);
  };
  return {
    useLanguage: () => ({
      language: 'en',
      t,
    }),
    translateForLanguage: (_language: string, key: string, params?: Record<string, string | number>) => t(key, params),
  };
});

describe('AdminDashboard chart accessibility', () => {
  jest.setTimeout(45000);

  beforeEach(() => {
    jest.clearAllMocks();
    mockIdleCallbacks.length = 0;
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 1, username: 'admin', email: 'admin@example.com', role: 'ADMIN' },
      token: 'admin-token',
      loading: false,
      login: jest.fn(),
      logout: jest.fn(),
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: {
        role: 'ADMIN',
        permissions: ['dashboard', 'orders', 'products', 'users', 'audit-logs', 'loyalty'],
      },
    });
    (adminApi.getLoyaltySummary as jest.Mock).mockResolvedValue({
      data: {
        totalAccounts: 42,
        tierCounts: { BRONZE: 30, SILVER: 8, GOLD: 3, PAW_VIP: 1 },
        activePointsTotal: 15800,
        lifetimePointsTotal: 22000,
        lifetimeIssuedPoints: 24000,
        lifetimeRedeemedPoints: 8200,
        lifetimeSpendTotal: 95000,
      },
    });
    (adminApi.getAbandonedCarts as jest.Mock).mockResolvedValue({
      data: {
        staleHours: 72,
        abandonedCartCount: 2,
        abandonedItemCount: 4,
        abandonedValue: 640,
        topProducts: [
          {
            productId: 91,
            productName: 'Interactive Feather Wand',
            sku: 'SKU-WAND-91',
            stock: 8,
            price: 160,
            cartUsers: 2,
            totalQuantity: 4,
            potentialRevenue: 640,
          },
        ],
      },
    });
    (adminApi.remindAbandonedCarts as jest.Mock).mockResolvedValue({
      data: {
        staleHours: 24,
        limit: 20,
        dryRun: true,
        candidates: 5,
        eligibleCount: 4,
        sent: 0,
        skippedCooldown: 1,
        failed: 0,
        cooldownHours: 24,
      },
    });
    (window as any).requestIdleCallback = jest.fn((callback: () => void) => {
      mockIdleCallbacks.push(callback);
      return mockIdleCallbacks.length;
    });
    (window as any).cancelIdleCallback = jest.fn();
  });

  afterEach(() => {
    delete (window as any).requestIdleCallback;
    delete (window as any).cancelIdleCallback;
  });

  it('exposes dashboard charts and trend data points with text alternatives', async () => {
    (adminApi.getDashboard as jest.Mock).mockResolvedValueOnce({
      data: {
        totalProducts: 8,
        totalOrders: 10,
        totalUsers: 5,
        totalRevenue: 1234.56,
        paidOrders: 8,
        pendingPaymentOrders: 2,
        pendingShipmentOrders: 1,
        shippedOrders: 3,
        ordersWithTracking: 2,
        ordersWithoutTracking: 1,
        completedOrders: 4,
        cancelledOrders: 0,
        lowStockProducts: 1,
        averageOrderValue: 154.32,
        conversionRate: 62.5,
        refundedOrders: 0,
        refundedAmount: 0,
        refundRate: 0,
        refundingPayments: 0,
        netRevenue: 1234.56,
        operationsSlaRiskTotal: 0,
        operationsSlaRisks: {},
        recentOrders: [],
        orderStatusBreakdown: {
          PENDING_PAYMENT: 2,
          PENDING_SHIPMENT: 1,
          SHIPPED: 3,
          COMPLETED: 4,
        },
        paymentMethodBreakdown: {
          STRIPE: 4,
        },
        salesTrend: [
          { date: '2026-06-01', orders: 3, revenue: 123.45 },
          { date: '2026-06-02', orders: 5, revenue: 456.78 },
        ],
        topProducts: [],
        lowStockList: [],
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByRole('img', { name: 'Order status chart' })).toBeInTheDocument();
    expect(screen.queryByTestId('tracking-widget')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Sales trend chart' })).not.toBeInTheDocument();

    await waitFor(() => expect(mockIdleCallbacks.length).toBeGreaterThan(0), { timeout: 10000 });

    act(() => {
      mockIdleCallbacks.forEach((callback) => callback());
    });

    expect(await screen.findByTestId('tracking-widget')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Sales trend chart' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2026-06-01: $123.45, 3 orders' })).toBeInTheDocument();
  });

  it('does not request dashboard data when the page is mounted without an admin session', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 2, username: 'customer', email: 'customer@example.com', role: 'USER' },
      token: 'customer-token',
      loading: false,
      login: jest.fn(),
      logout: jest.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByText('adminLayout.noPermission')).toBeInTheDocument();
    expect(adminApi.getDashboard).not.toHaveBeenCalled();
  });

  it('switches 7d/14d/30d trend ranges, syncs donut hover/focus state, and exports UTF-8 BOM CSV', async () => {
    const baseStats = {
      totalProducts: 8,
      totalOrders: 10,
      totalUsers: 5,
      totalRevenue: 1234.56,
      paidOrders: 8,
      pendingPaymentOrders: 2,
      pendingShipmentOrders: 1,
      shippedOrders: 3,
      ordersWithTracking: 2,
      ordersWithoutTracking: 1,
      completedOrders: 4,
      cancelledOrders: 0,
      lowStockProducts: 1,
      averageOrderValue: 154.32,
      conversionRate: 62.5,
      refundedOrders: 0,
      refundedAmount: 0,
      refundRate: 0,
      refundingPayments: 0,
      netRevenue: 1234.56,
      operationsSlaRiskTotal: 0,
      operationsSlaRisks: {},
      recentOrders: [],
      orderStatusBreakdown: {
        PENDING_PAYMENT: 2,
        PENDING_SHIPMENT: 1,
        SHIPPED: 3,
        COMPLETED: 4,
      },
      paymentMethodBreakdown: { STRIPE: 4 },
      salesTrend: [
        { date: '2026-06-01', orders: 3, revenue: 123.45 },
        { date: '2026-06-02', orders: 5, revenue: 456.78 },
      ],
      categoryRevenueBreakdown: [
        { categoryId: 1, categoryName: 'Dog Food', orders: 6, quantity: 10, revenue: 800 },
      ],
      brandRevenueBreakdown: [
        { brand: 'PawPilot', orders: 5, quantity: 9, revenue: 650 },
      ],
      couponRoi: [
        {
          couponId: 3,
          name: 'Welcome10',
          code: 'WEL10',
          claimed: 20,
          redeemed: 8,
          redemptionRate: 40,
          attributedRevenue: 900,
          discountCost: 90,
          netRevenue: 810,
        },
      ],
      abandonedCartInsights: {
        staleHours: 24,
        abandonedCartCount: 4,
        abandonedItemCount: 7,
        abandonedValue: 1350.5,
        topProducts: [
          {
            productId: 77,
            productName: 'Orthopedic Pet Sofa',
            stock: 6,
            price: 450,
            cartUsers: 3,
            totalQuantity: 4,
            potentialRevenue: 1120,
          },
        ],
      },
      topProducts: [],
      lowStockList: [],
    };
    (adminApi.getDashboard as jest.Mock)
      .mockResolvedValueOnce({ data: { ...baseStats, days: 7 } })
      .mockResolvedValueOnce({ data: { ...baseStats, days: 14 } });

    let capturedCsvText = '';
    const origBlob = global.Blob;
    class CapturingBlob extends origBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (Array.isArray(parts)) {
          capturedCsvText = parts.map((p) => String(p)).join('');
        }
      }
    }
    global.Blob = CapturingBlob as typeof Blob;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:dashboard-csv');
    URL.revokeObjectURL = jest.fn();

    try {
      render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AdminDashboard />
        </MemoryRouter>,
      );

      const btn7d = await screen.findByRole('button', { name: '7d' });
      const btn14d = screen.getByRole('button', { name: '14d' });
      expect(btn7d).toHaveAttribute('aria-pressed', 'true');
      expect(adminApi.getDashboard).toHaveBeenCalledWith(expect.objectContaining({ days: 7 }));

      fireEvent.click(btn14d);
      await waitFor(() => {
        expect(adminApi.getDashboard).toHaveBeenCalledWith(expect.objectContaining({ days: 14 }));
      });
      expect(btn14d).toHaveAttribute('aria-pressed', 'true');

      // Interactive donut legend focus sync
      const legendList = screen.getByRole('list');
      const completedLegend = within(legendList).getByRole('button', { name: /Completed/i });
      fireEvent.focus(completedLegend);
      expect(completedLegend).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getAllByText('40%').length).toBeGreaterThanOrEqual(1);

      // Full BI CSV export (KPI + Sales Trend + Category + Brand + Coupon ROI + Abandoned Carts)
      fireEvent.click(screen.getByRole('button', { name: /Export Full BI CSV/i }));
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:dashboard-csv');
      }, { timeout: 2500 });
      expect(capturedCsvText.startsWith('\uFEFF')).toBe(true);
      expect(capturedCsvText).toContain('Category revenue');
      expect(capturedCsvText).toContain('Dog Food');
      expect(capturedCsvText).toContain('Brand revenue');
      expect(capturedCsvText).toContain('PawPilot');
      expect(capturedCsvText).toContain('Coupon ROI');
      expect(capturedCsvText).toContain('Welcome10 (WEL10)');
      expect(capturedCsvText).toContain('Abandoned Carts (24h+)');
      expect(capturedCsvText).toContain('Orthopedic Pet Sofa');
      expect(capturedCsvText).toContain('1350.50');
    } finally {
      global.Blob = origBlob;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('renders right Y-axis for order counts, AA-contrast axis labels, dynamic tooltip width, and non-overlapping hit rects across 30 days', async () => {
    const thirtyDayTrend = Array.from({ length: 30 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0');
      return {
        date: `2026-06-${day}`,
        orders: idx === 14 ? 40 : (idx % 10) + 1,
        revenue: idx === 14 ? 9876543210.99 : 1234.56 + idx * 10,
      };
    });
    (adminApi.getDashboard as jest.Mock).mockResolvedValueOnce({
      data: {
        totalProducts: 8,
        totalOrders: 100,
        totalUsers: 50,
        totalRevenue: 99999999.99,
        paidOrders: 90,
        pendingPaymentOrders: 2,
        pendingShipmentOrders: 1,
        shippedOrders: 3,
        ordersWithTracking: 2,
        ordersWithoutTracking: 1,
        completedOrders: 40,
        cancelledOrders: 0,
        lowStockProducts: 1,
        averageOrderValue: 154.32,
        conversionRate: 62.5,
        refundedOrders: 0,
        refundedAmount: 0,
        refundRate: 0,
        refundingPayments: 0,
        netRevenue: 99999999.99,
        operationsSlaRiskTotal: 0,
        operationsSlaRisks: {},
        recentOrders: [],
        orderStatusBreakdown: { COMPLETED: 40 },
        paymentMethodBreakdown: { STRIPE: 40 },
        salesTrend: thirtyDayTrend,
        topProducts: [],
        lowStockList: [],
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    await waitFor(() => expect(mockIdleCallbacks.length).toBeGreaterThan(0), { timeout: 10000 });
    act(() => {
      mockIdleCallbacks.forEach((callback) => callback());
    });

    const chart = await screen.findByRole('img', { name: 'Sales trend chart' });

    // Right Y-axis for order counts (0, 20, 40)
    const rightAxis = within(chart).getByTestId('trend-right-y-axis');
    expect(within(rightAxis).getByText('0')).toBeInTheDocument();
    expect(within(rightAxis).getByText('20')).toBeInTheDocument();
    expect(within(rightAxis).getByText('40')).toBeInTheDocument();

    // Axis label contrast >= 4.5:1 (no #8c8c8c text fills)
    const axisTexts = Array.from(chart.querySelectorAll('text'));
    expect(axisTexts.length).toBeGreaterThan(0);
    axisTexts.forEach((node) => {
      expect(node.getAttribute('fill')).not.toBe('#8c8c8c');
    });

    // Non-overlapping hover hit rects across 30 days
    const hitButtons = within(chart).getAllByRole('button');
    expect(hitButtons).toHaveLength(30);
    for (let i = 0; i < hitButtons.length - 1; i += 1) {
      const currentX = Number(hitButtons[i].getAttribute('x'));
      const currentW = Number(hitButtons[i].getAttribute('width'));
      const nextX = Number(hitButtons[i + 1].getAttribute('x'));
      expect(currentW).toBeGreaterThan(0);
      expect(currentX + currentW).toBeLessThanOrEqual(nextX + 0.01);
    }

    // Dynamic SVG tooltip width expands past 184px for long revenue string
    fireEvent.mouseEnter(hitButtons[14]);
    const tooltipBox = within(chart).getByTestId('trend-chart-tooltip-box');
    expect(Number(tooltipBox.getAttribute('width'))).toBeGreaterThan(184);
    expect(within(chart).getByText('2026-06-15')).toBeInTheDocument();
  });

  it('wires 90d/custom date range, period scope & delta badges, category/brand/repeat-buyer cards, and tabbed ops deduplication', async () => {
    const richStats = {
      totalProducts: 12,
      totalOrders: 40,
      totalUsers: 20,
      totalRevenue: 4800,
      paidOrders: 35,
      pendingPaymentOrders: 2,
      pendingShipmentOrders: 3,
      shippedOrders: 10,
      ordersWithTracking: 8,
      ordersWithoutTracking: 2,
      completedOrders: 20,
      cancelledOrders: 5,
      lowStockProducts: 2,
      averageOrderValue: 137.14,
      conversionRate: 87.5,
      refundedOrders: 1,
      refundedAmount: 120,
      refundRate: 2.5,
      refundingPayments: 0,
      netRevenue: 4680,
      operationsSlaRiskTotal: 1,
      operationsSlaRisks: { delayedShipment: 1 },
      periodComparison: {
        current: { netRevenue: 2400, paidOrders: 18, averageOrderValue: 133.33, refundedAmount: 60 },
        previous: { netRevenue: 2000, paidOrders: 15, averageOrderValue: 133.33, refundedAmount: 100 },
        deltaPercent: { netRevenue: 20, paidOrders: 20, averageOrderValue: 0, refundedAmount: -40 },
      },
      categoryRevenueBreakdown: [
        { categoryId: 1, categoryName: 'Dog Food', orders: 12, quantity: 24, revenue: 1800 },
      ],
      brandRevenueBreakdown: [
        { brand: 'PawPilot', orders: 10, quantity: 18, revenue: 1500 },
      ],
      repeatBuyerStats: {
        uniqueBuyers: 16,
        repeatBuyers: 6,
        repeatBuyerRate: 37.5,
      },
      recentOrders: [],
      orderStatusBreakdown: { COMPLETED: 20, PENDING_PAYMENT: 2 },
      paymentMethodBreakdown: { STRIPE: 20 },
      salesTrend: [{ date: '2026-06-01', orders: 4, revenue: 500 }],
      topProducts: [],
      lowStockList: [],
    };
    (adminApi.getDashboard as jest.Mock)
      .mockResolvedValueOnce({ data: richStats })
      .mockResolvedValueOnce({ data: { ...richStats, days: 90 } })
      .mockResolvedValueOnce({ data: { ...richStats, dateRange: { startDate: '2026-05-01', endDate: '2026-05-31', days: 31 } } });

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId('admin-dashboard-category-breakdown')).toHaveTextContent('Dog Food');
    expect(screen.getByTestId('admin-dashboard-brand-breakdown')).toHaveTextContent('PawPilot');
    expect(screen.getByTestId('admin-dashboard-repeat-buyers')).toHaveTextContent('37.5');
    expect(screen.getAllByText('pages.adminDashboard.allTimeBadge').length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText('pages.adminDashboard.periodScopedBadge').length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText('+20.0%').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('-40.0%')).toBeInTheDocument();

    // 90d preset
    fireEvent.click(screen.getByText('90d'));
    await waitFor(() => {
      expect(adminApi.getDashboard).toHaveBeenCalledWith(expect.objectContaining({ days: 90 }));
    });

    // Custom date range
    fireEvent.click(screen.getByText('pages.adminDashboard.customRange'));
    const customBar = await screen.findByTestId('admin-dashboard-custom-range');
    const dateInputs = customBar.querySelectorAll<HTMLInputElement>('input[type="date"]');
    fireEvent.change(dateInputs[0], { target: { value: '2026-05-01' } });
    fireEvent.change(dateInputs[1], { target: { value: '2026-05-31' } });
    fireEvent.click(within(customBar).getByText('Apply'));

    await waitFor(() => {
      expect(adminApi.getDashboard).toHaveBeenCalledWith(expect.objectContaining({
        startDate: '2026-05-01',
        endDate: '2026-05-31',
      }));
    });

    // Operations hub tabs deduplicate stacked cards
    const opsHub = screen.getByTestId('admin-dashboard-ops-hub');
    const actionTab = opsHub.querySelector<HTMLButtonElement>('button[role="tab"]');
    expect(actionTab).toHaveAttribute('aria-selected', 'true');
    expect(within(opsHub).queryByText('Delayed shipments')).not.toBeInTheDocument();
    const tabs = opsHub.querySelectorAll<HTMLButtonElement>('button[role="tab"]');
    fireEvent.click(tabs[2]);
    expect(within(opsHub).getByText('Delayed shipments')).toBeInTheDocument();
  });

  it('renders loading skeleton initially, supports roving arrow keys on Ops Hub tabs, and renders funnel/coupon ROI/stock alert demand BI sections', async () => {
    let resolveStats!: (value: unknown) => void;
    (adminApi.getDashboard as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => { resolveStats = resolve; }),
    );

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('admin-dashboard-loading-skeleton')).toBeInTheDocument();

    await act(async () => {
      resolveStats({
        data: {
          totalProducts: 12,
          totalOrders: 40,
          totalUsers: 25,
          totalRevenue: 4000,
          recentOrders: [],
          orderStatusBreakdown: { COMPLETED: 30 },
          orderFunnel: {
            created: 40,
            paid: 35,
            shipped: 32,
            completed: 30,
            cancelled: 3,
            refunded: 2,
            avgHoursToShip: 6.4,
          },
          couponRoi: [
            {
              couponId: 9,
              name: 'VIP Summer',
              code: 'VIP20',
              claimed: 50,
              redeemed: 20,
              redemptionRate: 40,
              attributedRevenue: 1500,
              discountCost: 300,
              netRevenue: 1200,
            },
          ],
          topStockAlertDemand: [
            {
              productId: 44,
              productName: 'Grain-Free Salmon Kibble',
              stock: 0,
              activeAlerts: 17,
            },
          ],
        },
      });
    });

    const funnel = await screen.findByTestId('admin-dashboard-order-funnel');
    expect(funnel).toHaveTextContent('40');
    expect(funnel).toHaveTextContent('35');
    expect(funnel).toHaveTextContent('30');

    const couponRoiCard = screen.getByTestId('admin-dashboard-coupon-roi');
    expect(couponRoiCard).toHaveTextContent('VIP Summer');
    expect(couponRoiCard).toHaveTextContent('VIP20');
    expect(couponRoiCard).toHaveTextContent('40.0%');
    expect(couponRoiCard).toHaveTextContent('$1200.00');

    const stockDemandCard = screen.getByTestId('admin-dashboard-stock-alert-demand');
    expect(stockDemandCard).toHaveTextContent('Grain-Free Salmon Kibble');
    expect(stockDemandCard).toHaveTextContent('17');

    // Roving keyboard navigation & tabpanel wiring on Ops Hub
    const opsHub = screen.getByTestId('admin-dashboard-ops-hub');
    const tabs = opsHub.querySelectorAll<HTMLButtonElement>('button[role="tab"]');
    expect(tabs[0]).toHaveAttribute('aria-controls', 'admin-dashboard-ops-panel-actions');
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');
    expect(within(opsHub).getByRole('tabpanel')).toHaveAttribute('id', 'admin-dashboard-ops-panel-actions');

    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(within(opsHub).getByRole('tabpanel')).toHaveAttribute('id', 'admin-dashboard-ops-panel-returns');

    fireEvent.keyDown(tabs[1], { key: 'End' });
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(within(opsHub).getByRole('tabpanel')).toHaveAttribute('id', 'admin-dashboard-ops-panel-sla');
  });

  it('renders empty state for all-zero order funnel and renders Abandoned Carts BI panel with populated and empty states', async () => {
    (adminApi.getDashboard as jest.Mock).mockResolvedValueOnce({
      data: {
        totalProducts: 5,
        totalOrders: 0,
        totalUsers: 10,
        totalRevenue: 0,
        recentOrders: [],
        orderStatusBreakdown: {},
        orderFunnel: {
          created: 0,
          paid: 0,
          shipped: 0,
          completed: 0,
          cancelled: 0,
          refunded: 0,
          avgHoursToShip: null,
        },
        abandonedCartInsights: {
          staleHours: 24,
          abandonedCartCount: 3,
          abandonedItemCount: 5,
          abandonedValue: 899.5,
          topProducts: [
            {
              productId: 88,
              productName: 'Deluxe Cat Tree',
              stock: 4,
              price: 299.5,
              cartUsers: 2,
              totalQuantity: 3,
              potentialRevenue: 898.5,
            },
          ],
        },
      },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    const funnel = await screen.findByTestId('admin-dashboard-order-funnel');
    expect(funnel).toHaveTextContent('No order data');

    const abandonedCard = screen.getByTestId('admin-dashboard-abandoned-carts');
    expect(abandonedCard).toHaveTextContent('Abandoned Carts');
    expect(abandonedCard).toHaveTextContent('3');
    expect(abandonedCard).toHaveTextContent('5');
    expect(abandonedCard).toHaveTextContent('$899.50');
    expect(abandonedCard).toHaveTextContent('Deluxe Cat Tree');
    expect(abandonedCard).toHaveTextContent('$898.50');

    unmount();

    (adminApi.getDashboard as jest.Mock).mockResolvedValueOnce({
      data: {
        totalProducts: 5,
        totalOrders: 0,
        totalUsers: 10,
        totalRevenue: 0,
        recentOrders: [],
        orderStatusBreakdown: {},
        abandonedCartInsights: {
          staleHours: 48,
          abandonedCartCount: 0,
          abandonedItemCount: 0,
          abandonedValue: 0,
          topProducts: [],
        },
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    const emptyAbandonedCard = await screen.findByTestId('admin-dashboard-abandoned-carts');
    expect(emptyAbandonedCard).toHaveTextContent('No abandoned carts older than 48h right now.');
  });

  it('gates drilldowns by RBAC permissions, validates >365d custom range, surfaces stale warning + rollback on refresh error, and scales 90d/365d TrendChart cleanly', async () => {
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValueOnce({
      data: {
        role: 'ADMIN',
        roleCode: 'CUSTOMER_SERVICE',
        permissions: ['dashboard', 'orders', 'support'],
      },
    });

    const ninetyDayTrend = Array.from({ length: 90 }, (_, idx) => {
      const date = new Date(Date.UTC(2026, 0, 1 + idx)).toISOString().slice(0, 10);
      return { date, orders: (idx % 9) + 1, revenue: 100 + idx * 5 };
    });

    (adminApi.getDashboard as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          totalProducts: 10,
          totalOrders: 20,
          totalUsers: 12,
          totalRevenue: 2000,
          paidOrders: 18,
          lowStockProducts: 3,
          refundedOrders: 2,
          refundedAmount: 150,
          recentOrders: [],
          orderStatusBreakdown: { COMPLETED: 18 },
          salesTrend: ninetyDayTrend,
          topProducts: [],
          lowStockList: [],
          abandonedCartInsights: {
            staleHours: 24,
            abandonedCartCount: 2,
            abandonedItemCount: 3,
            abandonedValue: 450,
            topProducts: [
              {
                productId: 55,
                productName: 'Cat Litter Box',
                sku: 'SKU-55',
                stock: 3,
                price: 150,
                cartUsers: 2,
                totalQuantity: 3,
                potentialRevenue: 450,
              },
            ],
          },
        },
      })
      .mockRejectedValueOnce(new Error('Backend temporarily unavailable'));

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <AdminDashboard />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Last 7 days')).toBeInTheDocument();

    // CUSTOMER_SERVICE lacks products/inventory, audit-logs, system, and users/loyalty
    expect(adminApi.getLoyaltySummary).not.toHaveBeenCalled();
    expect(screen.queryByTestId('admin-dashboard-loyalty-tile')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Inventory management/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'View SKU' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Refund watch/i })).not.toBeInTheDocument();

    // Switch to Returns tab -> no audit-logs or system provider readiness buttons for CUSTOMER_SERVICE
    const opsHub = screen.getByTestId('admin-dashboard-ops-hub');
    const tabs = opsHub.querySelectorAll<HTMLButtonElement>('button[role="tab"]');
    fireEvent.click(tabs[1]);
    expect(screen.queryByRole('button', { name: /Open audit logs/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Provider webhooks/i })).not.toBeInTheDocument();

    // 90-day TrendChart dynamic barWidth & tickStride: zero overlapping bars and bounded x-axis ticks
    await waitFor(() => expect(mockIdleCallbacks.length).toBeGreaterThan(0), { timeout: 10000 });
    act(() => {
      mockIdleCallbacks.forEach((cb) => cb());
    });
    const chart = await screen.findByRole('img', { name: 'Sales trend chart' });
    const bars = within(chart).getAllByTestId('trend-chart-bar');
    expect(bars).toHaveLength(90);
    for (let i = 0; i < bars.length - 1; i += 1) {
      const rightEdge = Number(bars[i].getAttribute('x')) + Number(bars[i].getAttribute('width'));
      const nextLeftEdge = Number(bars[i + 1].getAttribute('x'));
      expect(rightEdge).toBeLessThan(nextLeftEdge);
    }
    const xTicks = within(chart).getAllByTestId('trend-chart-x-tick');
    expect(xTicks.length).toBeLessThanOrEqual(12);
    for (let i = 0; i < xTicks.length - 1; i += 1) {
      const x1 = Number(xTicks[i].getAttribute('x'));
      const x2 = Number(xTicks[i + 1].getAttribute('x'));
      expect(x2 - x1).toBeGreaterThanOrEqual(40);
    }

    // Custom range > 365 days rejected client-side without firing request
    fireEvent.click(screen.getByText('pages.adminDashboard.customRange'));
    const customBar = await screen.findByTestId('admin-dashboard-custom-range');
    const dateInputs = customBar.querySelectorAll<HTMLInputElement>('input[type="date"]');
    fireEvent.change(dateInputs[0], { target: { value: '2025-01-01' } });
    fireEvent.change(dateInputs[1], { target: { value: '2026-06-01' } });
    fireEvent.click(within(customBar).getByText('Apply'));

    expect(message.warning).toHaveBeenCalledWith('Custom range cannot exceed 365 days.');
    expect(adminApi.getDashboard).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Last 7 days')).toBeInTheDocument();

    // Valid custom range whose request fails -> stale alert + warning toast + rollback to Last 7 days
    fireEvent.change(dateInputs[0], { target: { value: '2026-04-01' } });
    fireEvent.change(dateInputs[1], { target: { value: '2026-04-30' } });
    fireEvent.click(within(customBar).getByText('Apply'));

    const staleAlert = await screen.findByTestId('admin-dashboard-stale-warning');
    expect(staleAlert).toHaveTextContent('Showing previous dashboard data because the latest refresh failed.');
    expect(message.warning).toHaveBeenCalledWith('Showing previous dashboard data because the latest refresh failed.');
    expect(screen.getByText('Last 7 days')).toBeInTheDocument();
  });

  it('renders Loyalty summary tile, wires abandoned-cart stale window selector + dry-run/send reminders, and exports periodComparison + full BI sections with custom range filename', async () => {
    (adminApi.getDashboard as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          totalProducts: 12,
          totalOrders: 50,
          totalUsers: 30,
          totalRevenue: 9999,
          paidOrders: 45,
          averageOrderValue: 222.2,
          netRevenue: 9500,
          refundedAmount: 499,
          recentOrders: [],
          orderStatusBreakdown: { COMPLETED: 40 },
          periodComparison: {
            current: { netRevenue: 1200, paidOrders: 10, averageOrderValue: 120, refundedAmount: 50 },
            previous: { netRevenue: 1000, paidOrders: 8, averageOrderValue: 125, refundedAmount: 20 },
            deltaPercent: { netRevenue: 20, paidOrders: 25, averageOrderValue: -4, refundedAmount: 150 },
          },
          repeatBuyerStats: { uniqueBuyers: 14, repeatBuyers: 5, repeatBuyerRate: 35.7 },
          orderFunnel: { created: 15, paid: 10, shipped: 9, completed: 8, cancelled: 2, refunded: 1, avgHoursToShip: 5.2 },
          topStockAlertDemand: [{ productId: 88, productName: 'Omega Salmon Oil', stock: 0, activeAlerts: 11 }],
          abandonedCartInsights: {
            staleHours: 24,
            abandonedCartCount: 3,
            abandonedItemCount: 6,
            abandonedValue: 780,
            topProducts: [
              {
                productId: 77,
                productName: 'Orthopedic Pet Sofa',
                sku: 'SOFA-77',
                stock: 5,
                price: 260,
                cartUsers: 3,
                totalQuantity: 3,
                potentialRevenue: 780,
              },
            ],
          },
          salesTrend: [{ date: '2026-05-01', orders: 4, revenue: 400 }],
          topProducts: [],
          lowStockList: [],
        },
      })
      .mockResolvedValueOnce({
        data: {
          totalProducts: 12,
          totalOrders: 50,
          totalUsers: 30,
          totalRevenue: 9999,
          paidOrders: 45,
          averageOrderValue: 222.2,
          netRevenue: 9500,
          refundedAmount: 499,
          recentOrders: [],
          orderStatusBreakdown: { COMPLETED: 40 },
          dateRange: { startDate: '2026-05-01', endDate: '2026-05-15', days: 15 },
          periodComparison: {
            current: { netRevenue: 1200, paidOrders: 10, averageOrderValue: 120, refundedAmount: 50 },
            previous: { netRevenue: 1000, paidOrders: 8, averageOrderValue: 125, refundedAmount: 20 },
            deltaPercent: { netRevenue: 20, paidOrders: 25, averageOrderValue: -4, refundedAmount: 150 },
          },
          repeatBuyerStats: { uniqueBuyers: 14, repeatBuyers: 5, repeatBuyerRate: 35.7 },
          orderFunnel: { created: 15, paid: 10, shipped: 9, completed: 8, cancelled: 2, refunded: 1, avgHoursToShip: 5.2 },
          topStockAlertDemand: [{ productId: 88, productName: 'Omega Salmon Oil', stock: 0, activeAlerts: 11 }],
          abandonedCartInsights: {
            staleHours: 24,
            abandonedCartCount: 3,
            abandonedItemCount: 6,
            abandonedValue: 780,
            topProducts: [],
          },
          salesTrend: [{ date: '2026-05-01', orders: 4, revenue: 400 }],
          topProducts: [],
          lowStockList: [],
        },
      });

    let capturedCsvText = '';
    let capturedDownloadName = '';
    const origBlob = global.Blob;
    class CapturingBlob extends origBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        if (Array.isArray(parts)) {
          capturedCsvText = parts.map((p) => String(p)).join('');
        }
      }
    }
    global.Blob = CapturingBlob as typeof Blob;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn(() => 'blob:custom-csv');
    URL.revokeObjectURL = jest.fn();
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      capturedDownloadName = this.download;
    });

    try {
      render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <AdminDashboard />
        </MemoryRouter>,
      );

      // Loyalty tile loads and shows accounts + active points + Manage Loyalty link
      const loyaltyTile = await screen.findByTestId('admin-dashboard-loyalty-tile', {}, { timeout: 10000 });
      expect(loyaltyTile).toHaveTextContent('Loyalty Program');
      expect(loyaltyTile).toHaveTextContent('42 members');
      expect(loyaltyTile).toHaveTextContent('15800 active pts');
      expect(within(loyaltyTile).getByRole('button', { name: 'Manage Loyalty' })).toBeInTheDocument();

      // Abandoned carts SKU drilldown + stale window switch to 72h+
      const abandonedSection = screen.getByTestId('admin-dashboard-abandoned-carts');
      expect(within(abandonedSection).getByRole('button', { name: 'View SKU' })).toBeInTheDocument();
      fireEvent.click(within(abandonedSection).getByRole('button', { name: '72h+' }));
      await waitFor(() => {
        expect(adminApi.getAbandonedCarts).toHaveBeenCalledWith(72, 10, expect.any(Object));
      }, { timeout: 10000 });
      expect(await within(abandonedSection).findByText('Interactive Feather Wand', {}, { timeout: 10000 })).toBeInTheDocument();

      // Dry Run abandoned cart reminders
      fireEvent.click(within(abandonedSection).getByRole('button', { name: 'Dry Run' }));
      await waitFor(() => {
        expect(adminApi.remindAbandonedCarts).toHaveBeenCalledWith({
          staleHours: 72,
          limit: 20,
          dryRun: true,
        });
      }, { timeout: 10000 });
      expect(message.info).toHaveBeenCalledWith('Dry run: 4 eligible of 5 candidates (1 in cooldown).');

      // Send Reminders confirmation modal -> confirmed dispatch
      (adminApi.remindAbandonedCarts as jest.Mock).mockResolvedValueOnce({
        data: {
          staleHours: 72,
          limit: 20,
          dryRun: false,
          candidates: 5,
          eligibleCount: 4,
          sent: 4,
          skippedCooldown: 1,
          failed: 0,
          cooldownHours: 24,
        },
      });
      const sendRemindersBtn = within(abandonedSection).getByRole('button', { name: 'Send Reminders' });
      await waitFor(() => expect(sendRemindersBtn).not.toBeDisabled(), { timeout: 10000 });
      fireEvent.click(sendRemindersBtn);
      const confirmDialog = await screen.findByRole('dialog', {}, { timeout: 10000 });
      expect(confirmDialog).toHaveTextContent('Send abandoned-cart reminder emails to eligible shoppers (72h+ inactive)?');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Send Reminders' }));
      await waitFor(() => {
        expect(adminApi.remindAbandonedCarts).toHaveBeenCalledWith({
          staleHours: 72,
          limit: 20,
          dryRun: false,
        });
      }, { timeout: 10000 });
      expect(message.success).toHaveBeenCalledWith('Sent 4 reminder(s) (1 skipped in cooldown, 0 failed).');

      // Apply custom date range & verify CSV exports periodComparison.current + repeatBuyerStats + orderFunnel + topStockAlertDemand + custom range filename
      fireEvent.click(screen.getByText('pages.adminDashboard.customRange'));
      const customBar = await screen.findByTestId('admin-dashboard-custom-range', {}, { timeout: 10000 });
      const dateInputs = customBar.querySelectorAll<HTMLInputElement>('input[type="date"]');
      fireEvent.change(dateInputs[0], { target: { value: '2026-05-01' } });
      fireEvent.change(dateInputs[1], { target: { value: '2026-05-15' } });
      fireEvent.click(within(customBar).getByText('Apply'));

      await waitFor(() => {
        expect(adminApi.getDashboard).toHaveBeenCalledWith(expect.objectContaining({
          startDate: '2026-05-01',
          endDate: '2026-05-15',
        }));
      }, { timeout: 10000 });

      fireEvent.click(screen.getByRole('button', { name: /Export Full BI CSV/i }));
      expect(capturedDownloadName).toContain('2026-05-01_to_2026-05-15');
      expect(capturedCsvText).toContain('Net revenue,1200.00');
      expect(capturedCsvText).toContain('Paid orders,10');
      expect(capturedCsvText).toContain('Avg. order value,120.00');
      expect(capturedCsvText).toContain('Refunded amount,50.00');
      expect(capturedCsvText).toContain('Repeat buyers');
      expect(capturedCsvText).toContain('35.7%');
      expect(capturedCsvText).toContain('Order funnel');
      expect(capturedCsvText).toContain('Restock Demand');
      expect(capturedCsvText).toContain('Omega Salmon Oil');
    } finally {
      clickSpy.mockRestore();
      global.Blob = origBlob;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('links Loyalty tile to /admin/loyalty with loyalty permission, falls back to /admin/users with users-only permission, and refreshes non-default abandoned-cart window on range change', async () => {
    const baseDashboard = {
      totalProducts: 12,
      totalOrders: 50,
      totalUsers: 30,
      totalRevenue: 9999,
      paidOrders: 45,
      recentOrders: [],
      orderStatusBreakdown: { COMPLETED: 40 },
      salesTrend: [{ date: '2026-05-01', orders: 4, revenue: 400 }],
      topProducts: [],
      lowStockList: [],
      abandonedCartInsights: {
        staleHours: 24,
        abandonedCartCount: 3,
        abandonedItemCount: 6,
        abandonedValue: 780,
        topProducts: [],
      },
    };

    (adminApi.getMyPermissions as jest.Mock).mockResolvedValueOnce({
      data: { role: 'ADMIN', permissions: ['dashboard', 'loyalty'] },
    });
    (adminApi.getDashboard as jest.Mock)
      .mockResolvedValueOnce({ data: baseDashboard })
      .mockResolvedValueOnce({ data: baseDashboard });
    (adminApi.getAbandonedCarts as jest.Mock)
      .mockResolvedValueOnce({
        data: {
          staleHours: 72,
          abandonedCartCount: 2,
          abandonedItemCount: 4,
          abandonedValue: 640,
          topProducts: [{ productId: 91, productName: 'Stale Wand v1', sku: 'W1', stock: 5, price: 160, cartUsers: 2, totalQuantity: 4, potentialRevenue: 640 }],
        },
      })
      .mockResolvedValueOnce({
        data: {
          staleHours: 72,
          abandonedCartCount: 4,
          abandonedItemCount: 8,
          abandonedValue: 1280,
          topProducts: [{ productId: 92, productName: 'Fresh Wand v2', sku: 'W2', stock: 9, price: 160, cartUsers: 4, totalQuantity: 8, potentialRevenue: 1280 }],
        },
      });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
          <Route path="/admin/loyalty" element={<div data-testid="route-admin-loyalty">Loyalty Page</div>} />
          <Route path="/admin/users" element={<div data-testid="route-admin-users">Users Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const loyaltyTile = await screen.findByTestId('admin-dashboard-loyalty-tile', {}, { timeout: 10000 });
    const abandonedSection = screen.getByTestId('admin-dashboard-abandoned-carts');

    // Switch abandoned cart window to 72h+
    fireEvent.click(within(abandonedSection).getByRole('button', { name: '72h+' }));
    expect(await within(abandonedSection).findByText('Stale Wand v1', {}, { timeout: 10000 })).toBeInTheDocument();

    // Change date range from 7d -> 14d: must re-fetch 72h abandoned carts instead of keeping stale data
    fireEvent.click(screen.getByRole('button', { name: '14d' }));
    await waitFor(() => {
      expect(adminApi.getAbandonedCarts).toHaveBeenCalledTimes(2);
      expect(adminApi.getAbandonedCarts).toHaveBeenLastCalledWith(72, 10, expect.any(Object));
    }, { timeout: 10000 });
    expect(await within(abandonedSection).findByText('Fresh Wand v2', {}, { timeout: 10000 })).toBeInTheDocument();

    // Loyalty permission navigates to /admin/loyalty (even without users permission)
    fireEvent.click(within(loyaltyTile).getByRole('button', { name: 'Manage Loyalty' }));
    expect(await screen.findByTestId('route-admin-loyalty')).toBeInTheDocument();

    unmount();

    // Users-only permission (no loyalty permission) falls back to /admin/users
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValueOnce({
      data: { role: 'ADMIN', permissions: ['dashboard', 'users'] },
    });
    (adminApi.getDashboard as jest.Mock).mockResolvedValueOnce({ data: baseDashboard });

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
          <Route path="/admin/loyalty" element={<div data-testid="route-admin-loyalty">Loyalty Page</div>} />
          <Route path="/admin/users" element={<div data-testid="route-admin-users">Users Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const fallbackTile = await screen.findByTestId('admin-dashboard-loyalty-tile', {}, { timeout: 10000 });
    fireEvent.click(within(fallbackTile).getByRole('button', { name: 'Manage Loyalty' }));
    expect(await screen.findByTestId('route-admin-users')).toBeInTheDocument();
  });
});

describe('AdminDashboard mobile layout regression guards', () => {
  it('keeps the mobile hero from clipping the commercial-readiness score', () => {
    const css = readAdminDashboardCss();
    const f2810Css = css.slice(css.indexOf('/* F2810'));

    expect(f2810Css).toMatch(/@media \(max-width:\s*720px\)\s*\{/);
    expect(f2810Css).toMatch(/\.admin-dashboard__hero\s*\{[\s\S]*?position:\s*relative\s*!important;[\s\S]*?top:\s*auto\s*!important;[\s\S]*?height:\s*auto\s*!important;[\s\S]*?max-height:\s*none\s*!important;[\s\S]*?overflow:\s*visible\s*!important;/);
    expect(f2810Css).toMatch(/\.admin-dashboard__hero::after\s*\{[\s\S]*?display:\s*none;/);
    expect(f2810Css).toMatch(/\.admin-dashboard__readiness\s*\{[\s\S]*?margin-top:\s*4px;[\s\S]*?scroll-margin-top:\s*16px;/);
    expect(f2810Css).toMatch(/@media \(max-width:\s*430px\)\s*\{[\s\S]*?\.admin-dashboard__heroMeta\s*\{[\s\S]*?overflow-y:\s*visible;/);
  });

  it('keeps readiness badges unclipped, prevents mid-word breaks, and balances desktop KPI/ops grids without orphans', () => {
    const css = readAdminDashboardCss();
    const source = fs.readFileSync(path.resolve(__dirname, 'AdminDashboard.tsx'), 'utf8');

    expect(source).toContain('admin-dashboard__readinessBadge');
    expect(source).toContain('admin-dashboard__kpiGridFive');
    expect(css).toMatch(/\.admin-dashboard__readinessBadge\.ant-tag[\s\S]*?white-space:\s*nowrap/);
    expect(css).toMatch(/\.admin-dashboard__readinessBadge\.ant-tag \.shop-tag__text[\s\S]*?overflow:\s*visible;[\s\S]*?text-overflow:\s*clip;/);
    expect(css).toMatch(/\.admin-dashboard__readinessItem small[\s\S]*?overflow-wrap:\s*break-word;[\s\S]*?word-break:\s*normal;/);
    expect(css).toMatch(/\.admin-dashboard__kpiGridFive\s*\{[\s\S]*?grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
    expect(css).toMatch(/@media \(min-width:\s*901px\)[\s\S]*?\.admin-dashboard__actionGrid\s*\{[\s\S]*?grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
    expect(css).toMatch(/@media \(min-width:\s*901px\)[\s\S]*?\.admin-dashboard__paymentOpsGrid\s*\{[\s\S]*?grid-template-columns:\s*repeat\(6,\s*minmax\(0,\s*1fr\)\)/);
    expect(css).not.toContain('overflow-wrap: anywhere');
  });

  it('links low-stock alerts to /admin/inventory?level=low and elevates core KPIs + sales trend above the desktop fold', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'AdminDashboard.tsx'), 'utf8');

    expect(source).not.toContain("target: '/admin/products?stock=low'");
    expect(source.match(/target:\s*'\/admin\/inventory\?level=low'/g)?.length).toBe(2);
    expect(source.match(/navigate\('\/admin\/inventory\?level=low'\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source).not.toContain('window.location.reload');
    expect(source.indexOf('admin-dashboard__statRow--primary')).toBeLessThan(source.indexOf('admin-dashboard__readiness'));
    expect(source.indexOf('admin-dashboard__analyticsRow')).toBeLessThan(source.indexOf('admin-dashboard__readiness'));
    expect(source).toContain('Math.max(82, Math.ceil(maxTickChars * 7.2) + 18)');
    expect(source).not.toContain('left: 54');
    expect(source).toContain('scroll={{ x: 320 }}');
    expect(source).toContain('ellipsis: true');
    expect(source).toContain('funnelSteps.some((step) => step.count > 0)');
  });

  it('wires actionable drilldowns for low-stock KPI, recent orders, low-stock list, and stock-alert demand, plus in-place retry on load failure', async () => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 1, username: 'admin', role: 'ADMIN' },
      token: 'admin-token',
      loading: false,
      login: jest.fn(),
      logout: jest.fn(),
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: {
        role: 'ADMIN',
        permissions: ['dashboard', 'orders', 'products', 'users', 'audit-logs', 'loyalty'],
      },
    });
    (adminApi.getLoyaltySummary as jest.Mock).mockResolvedValue({
      data: {
        totalAccounts: 0,
        tierCounts: {},
        activePointsTotal: 0,
        lifetimePointsTotal: 0,
        lifetimeIssuedPoints: 0,
        lifetimeRedeemedPoints: 0,
        lifetimeSpendTotal: 0,
      },
    });
    const dashboardData = {
      totalRevenue: 1200,
      netRevenue: 1100,
      totalOrders: 10,
      totalUsers: 25,
      totalProducts: 14,
      pendingOrders: 2,
      pendingPaymentOrders: 1,
      pendingShipmentOrders: 1,
      paidOrders: 8,
      completedOrders: 6,
      lowStockProducts: 2,
      conversionRate: 80,
      averageOrderValue: 120,
      recentOrders: [
        {
          id: 701,
          orderNo: 'ORD-2026-701',
          userId: 12,
          totalAmount: 299.5,
          status: 'PENDING_SHIPMENT',
          createdAt: '2026-12-02T12:00:00Z',
        },
      ],
      orderStatusBreakdown: { PENDING_SHIPMENT: 1 },
      lowStockList: [
        { id: 301, name: 'Puppy Dental Chews', stock: 2, price: 89, categoryId: 1 },
      ],
      topStockAlertDemand: [
        { productId: 302, productName: 'Deluxe Cat Condo', stock: 0, activeAlerts: 9 },
      ],
    };

    const RouteProbe: React.FC = () => {
      const location = useLocation();
      return <div data-testid="route-probe">{`${location.pathname}${location.search}`}</div>;
    };

    (adminApi.getDashboard as jest.Mock)
      .mockRejectedValueOnce(new Error('dashboard offline'))
      .mockResolvedValue({ data: dashboardData });

    const renderWithRouter = () => render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/inventory" element={<RouteProbe />} />
          <Route path="/admin/orders" element={<RouteProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const firstRender = renderWithRouter();

    // Error recovery retries in-place without window.location.reload
    const retryBtn = await screen.findByRole('button', { name: 'Retry loading dashboard' });
    fireEvent.click(retryBtn);

    expect(await screen.findByText('Puppy Dental Chews')).toBeInTheDocument();
    expect(adminApi.getDashboard).toHaveBeenCalledTimes(2);

    // 1. Low-stock KPI card drills into /admin/inventory?level=low
    fireEvent.click(screen.getByRole('button', { name: 'Inventory management: Low stock (2)' }));
    expect(await screen.findByTestId('route-probe')).toHaveTextContent('/admin/inventory?level=low');
    firstRender.unmount();

    // 2. Recent Orders row action drills into /admin/orders?keyword=<orderNo>
    const secondRender = renderWithRouter();
    fireEvent.click(await screen.findByRole('button', { name: 'View order: ORD-2026-701' }));
    expect(await screen.findByTestId('route-probe')).toHaveTextContent('/admin/orders?keyword=ORD-2026-701');
    secondRender.unmount();

    // 3. Low Stock List item Restock drills into /admin/inventory?keyword=<productName>
    const thirdRender = renderWithRouter();
    fireEvent.click(await screen.findByRole('button', { name: 'Restock: Puppy Dental Chews' }));
    expect(await screen.findByTestId('route-probe')).toHaveTextContent('/admin/inventory?keyword=Puppy%20Dental%20Chews');
    thirdRender.unmount();

    // 4. Top Stock-Alert Demand row Restock drills into /admin/inventory?keyword=<productName>
    renderWithRouter();
    fireEvent.click(await screen.findByRole('button', { name: 'Restock: Deluxe Cat Condo' }));
    expect(await screen.findByTestId('route-probe')).toHaveTextContent('/admin/inventory?keyword=Deluxe%20Cat%20Condo');
  });

  it('renders Return Root-Cause Analytics panel with reason drilldown and product inspection link', async () => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 1, username: 'admin', role: 'ADMIN' },
      token: 'admin-token',
      loading: false,
      login: jest.fn(),
      logout: jest.fn(),
    });
    (adminApi.getMyPermissions as jest.Mock).mockResolvedValue({
      data: {
        role: 'ADMIN',
        permissions: ['dashboard', 'orders', 'products', 'users', 'audit-logs', 'loyalty'],
      },
    });
    (adminApi.getLoyaltySummary as jest.Mock).mockResolvedValue({
      data: {
        totalAccounts: 0,
        tierCounts: {},
        activePointsTotal: 0,
        lifetimePointsTotal: 0,
        lifetimeIssuedPoints: 0,
        lifetimeRedeemedPoints: 0,
        lifetimeSpendTotal: 0,
      },
    });
    (adminApi.getDashboard as jest.Mock).mockResolvedValue({
      data: {
        totalRevenue: 2400,
        netRevenue: 2150,
        totalOrders: 20,
        totalUsers: 30,
        totalProducts: 12,
        pendingOrders: 1,
        paidOrders: 18,
        completedOrders: 15,
        lowStockProducts: 1,
        conversionRate: 85,
        averageOrderValue: 120,
        recentOrders: [],
        orderStatusBreakdown: { COMPLETED: 15 },
        lowStockList: [],
      },
    });
    (adminApi.getReturnAnalytics as jest.Mock).mockResolvedValue({
      data: {
        rangeDays: 7,
        dateRange: { startDate: '2026-11-26', endDate: '2026-12-03', days: 7 },
        totalOrders: 20,
        returnRequestedCount: 3,
        returnApprovedCount: 2,
        returnRejectedCount: 0,
        completedReturnCount: 2,
        returnRatePct: 15.0,
        totalRefundedAmount: 250.0,
        avgHoursToApprove: 4.5,
        avgHoursToRefund: 12.2,
        topReasons: [
          { reason: 'Wrong size', count: 2, sharePct: 66.7, refundedAmount: 180.0 },
        ],
        topReturnedProducts: [
          {
            productId: 404,
            productName: 'Reflective Dog Harness',
            brand: 'PawGear',
            categoryName: 'Walk',
            returnedUnits: 2,
            soldUnits: 10,
            returnRatePct: 20.0,
            refundedValue: 180.0,
          },
        ],
      },
    });

    const RouteProbe: React.FC = () => {
      const location = useLocation();
      return <div data-testid="route-probe">{`${location.pathname}${location.search}`}</div>;
    };

    const first = render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/orders" element={<RouteProbe />} />
          <Route path="/admin/products" element={<RouteProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const panel = await screen.findByTestId('admin-dashboard-return-analytics');
    await waitFor(() => {
      expect(within(panel).getByText('15.0%')).toBeInTheDocument();
      expect(within(panel).getByText('4.5h')).toBeInTheDocument();
      expect(within(panel).getByText('12.2h')).toBeInTheDocument();
      expect(within(panel).getByText('Wrong size')).toBeInTheDocument();
      expect(within(panel).getByText('Reflective Dog Harness')).toBeInTheDocument();
    });

    fireEvent.click(within(panel).getByRole('button', { name: 'Wrong size (2)' }));
    expect(await screen.findByTestId('route-probe')).toHaveTextContent('/admin/orders?status=RETURN_REQUESTED');
    first.unmount();

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/orders" element={<RouteProbe />} />
          <Route path="/admin/products" element={<RouteProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const secondPanel = await screen.findByTestId('admin-dashboard-return-analytics');
    (adminApi.exportAnalyticsCsv as jest.Mock).mockResolvedValueOnce({
      data: new Blob(['metric,value\n'], { type: 'text/csv' }),
      truncated: false,
      returnedCount: 1,
      exportLimit: 5000,
    });
    const exportReturnsBtn = await screen.findByTestId('admin-dashboard-export-returns-csv');
    fireEvent.click(exportReturnsBtn);
    await waitFor(() => {
      expect(adminApi.exportAnalyticsCsv).toHaveBeenCalledWith(expect.objectContaining({
        report: 'returns',
        days: 7,
      }));
    });

    const inspectBtn = await within(secondPanel).findByRole('button', { name: 'Inspect product: Reflective Dog Harness' });
    fireEvent.click(inspectBtn);
    expect(await screen.findByTestId('route-probe')).toHaveTextContent('/admin/products?keyword=Reflective%20Dog%20Harness');
  });
});
