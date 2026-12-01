import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { adminApi } from '../api/admin';
import { useAuth } from '../hooks/useAuth';
import AdminDashboard from './AdminDashboard';

const readAdminDashboardCss = () => fs.readFileSync(path.resolve(__dirname, 'AdminDashboard.css'), 'utf8');

const mockIdleCallbacks: Array<() => void> = [];

jest.mock('../api/admin', () => ({
  adminApi: {
    getDashboard: jest.fn(),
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
  };
});

describe('AdminDashboard chart accessibility', () => {
  jest.setTimeout(20000);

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
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:dashboard-csv');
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

  it('links low-stock alerts to /admin/inventory and elevates core KPIs + sales trend above the desktop fold', () => {
    const source = fs.readFileSync(path.resolve(__dirname, 'AdminDashboard.tsx'), 'utf8');

    expect(source).not.toContain("target: '/admin/products?stock=low'");
    expect(source.match(/target:\s*'\/admin\/inventory'/g)?.length).toBe(2);
    expect(source.match(/navigate\('\/admin\/inventory'\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(source.indexOf('admin-dashboard__statRow--primary')).toBeLessThan(source.indexOf('admin-dashboard__readiness'));
    expect(source.indexOf('admin-dashboard__analyticsRow')).toBeLessThan(source.indexOf('admin-dashboard__readiness'));
    expect(source).toContain('Math.max(82, Math.ceil(maxTickChars * 7.2) + 18)');
    expect(source).not.toContain('left: 54');
    expect(source).toContain('scroll={{ x: 320 }}');
    expect(source).toContain('ellipsis: true');
    expect(source).toContain('funnelSteps.some((step) => step.count > 0)');
  });
});
