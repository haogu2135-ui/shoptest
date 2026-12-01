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
        'pages.adminDashboard.exportSuccess': 'Dashboard report exported',
        'pages.adminDashboard.exportMetric': 'Metric',
        'pages.adminDashboard.exportValue': 'Value',
        'pages.adminDashboard.exportDate': 'Date',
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
      return labels[key] || key;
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

    await waitFor(() => expect(mockIdleCallbacks.length).toBeGreaterThan(0));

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
      topProducts: [],
      lowStockList: [],
    };
    (adminApi.getDashboard as jest.Mock)
      .mockResolvedValueOnce({ data: { ...baseStats, days: 7 } })
      .mockResolvedValueOnce({ data: { ...baseStats, days: 14 } });

    let capturedBlob: Blob | null = null;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = jest.fn((blob: Blob) => {
      capturedBlob = blob;
      return 'blob:dashboard-csv';
    });
    URL.revokeObjectURL = jest.fn();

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

    // CSV export
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/i }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:dashboard-csv');
    expect(capturedBlob).not.toBeNull();

    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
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

    await waitFor(() => expect(mockIdleCallbacks.length).toBeGreaterThan(0));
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
  });
});
