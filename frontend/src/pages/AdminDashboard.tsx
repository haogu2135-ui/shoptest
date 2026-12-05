import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Col, Row, Table } from 'antd';
import {
  ShoppingOutlined, TeamOutlined, CheckCircleOutlined, ClockCircleOutlined, WarningOutlined, DownloadOutlined, GiftOutlined, MailOutlined,
} from '@ant-design/icons';
import { ShopIcon, SI } from '../components/ShopIcon';
import { useNavigate } from 'react-router-dom';
import { createApiAbortController } from '../api';
import { adminApi } from '../api/admin';
import type {
  AbandonedCartInsights,
  AbandonedCartProductItem,
  AdminLoyaltySummary,
  DashboardCouponRoiItem,
  DashboardStats,
  DashboardStockAlertDemandItem,
  Order,
  ReturnAnalyticsResponse,
} from '../types';
import { useAuth } from '../hooks/useAuth';
import { useAdminPermissions } from '../hooks/useAdminPermissions';
import { useLanguage } from '../i18n';
import { useMarket } from '../hooks/useMarket';
import SeventeenTrackWidget from '../components/SeventeenTrackWidget';
import { downloadBlob } from '../utils/adminDownload';
import { paymentMethodLabel } from '../utils/paymentMethods';
import { getApiErrorMessage } from '../utils/apiError';
import { formatSafeDateTime } from '../utils/dateFormat';
import PageError from '../components/PageError';
import { resolveProductImage } from '../utils/productMedia';
import { isAdminRole } from '../utils/roles';
import { getEffectiveRole, hasAdminPermission, isSuperAdminRole, LOYALTY_PAGE_PERMISSION } from '../utils/roles';
import { reportNonBlockingError } from '../utils/nonBlockingError';
import { cancelIdleTask, scheduleIdleTask, type ScheduledIdleTask } from '../utils/idleScheduler';
import { handleRovingTablistKeyDown } from '../utils/tablistKeyboard';
import ShopAlert from '../components/ShopAlert';
import ShopButton from '../components/ShopButton';
import ShopConfirm from '../components/ShopConfirm';
import ShopSkeleton from '../components/ShopSkeleton';
import ShopProgress from '../components/ShopProgress';
import ShopStatistic from '../components/ShopStatistic';
import ShopAvatar from '../components/ShopAvatar';
import ShopList from '../components/ShopList';
import ShopTag from '../components/ShopTag';
import ShopSpace from '../components/ShopSpace';
import ShopTypography from '../components/ShopTypography';
import ShopCard from '../components/ShopCard';
import message from '../components/ShopMessage';
import './AdminDashboard.css';

const Title = ShopTypography.Title;

const statusColors: Record<string, string> = {
  PENDING_PAYMENT: 'orange',
  PENDING_SHIPMENT: 'blue',
  SHIPPED: 'cyan',
  COMPLETED: 'green',
  CANCELLED: 'red',
  RETURN_REQUESTED: 'gold',
  RETURN_APPROVED: 'geekblue',
  RETURN_SHIPPED: 'cyan',
  RETURN_REFUNDING: 'magenta',
  RETURNED: 'purple',
  REFUNDED: 'purple',
};

const ORDER_STATUS_LABEL_KEYS = new Set([...Object.keys(statusColors), 'PENDING_RECEIPT']);

const normalizeStatusCode = (status?: string) => String(status || '').trim().toUpperCase();

type TopDashboardProduct = NonNullable<DashboardStats['topProducts']>[number];

type TrendChartProps = {
  data: Array<{ date: string; orders: number; revenue: number }>;
  formatMoney: (value: number) => string;
  labels: {
    noTrendData: string;
    salesTrendChart: string;
    orders: string;
    revenue: string;
    orderUnit: string;
  };
};

const EMPTY_SALES_TREND: TrendChartProps['data'] = [];

const estimateSvgTextWidth = (text: string) => Array.from(text).reduce(
  (sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 13 : 7.8),
  0,
);

const TrendChartComponent: React.FC<TrendChartProps> = ({ data, formatMoney, labels }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (!data.length) {
    return <div className="admin-dashboard__chartEmpty">{labels.noTrendData}</div>;
  }

  const width = 720;
  const height = 216;
  const maxima = data.reduce((current, item) => {
    current.revenue = Math.max(current.revenue, Number(item.revenue || 0));
    current.orders = Math.max(current.orders, Number(item.orders || 0));
    return current;
  }, { revenue: 0, orders: 0 });
  const maxRevenue = Math.max(maxima.revenue, 1);
  const maxOrders = Math.max(maxima.orders, 1);
  const yAxisTicks = [0, 0.5, 1].map((ratio) => ({
    ratio,
    label: formatMoney(maxRevenue * ratio),
  }));
  const orderAxisTicks = maxOrders <= 1
    ? [{ ratio: 0, label: '0' }, { ratio: 1, label: String(maxOrders) }]
    : [0, 0.5, 1].map((ratio) => ({
        ratio,
        label: String(Math.round(maxOrders * ratio)),
      }));
  const maxTickChars = yAxisTicks.reduce((longest, tick) => Math.max(longest, tick.label.length), 0);
  const maxOrderTickChars = orderAxisTicks.reduce((longest, tick) => Math.max(longest, tick.label.length), 0);
  const leftPadding = Math.min(124, Math.max(82, Math.ceil(maxTickChars * 7.2) + 18));
  const rightPadding = Math.min(72, Math.max(44, Math.ceil(maxOrderTickChars * 7.2) + 18));
  const padding = { top: 16, right: rightPadding, bottom: 36, left: leftPadding };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const approxSlotWidth = chartWidth / Math.max(1, data.length);
  const plotInset = data.length > 1 ? Math.min(16, Math.max(4, Math.ceil(approxSlotWidth * 0.35))) : 0;
  const plotWidth = Math.max(1, chartWidth - plotInset * 2);
  const step = data.length > 1 ? plotWidth / (data.length - 1) : chartWidth;
  const barWidth = data.length > 1
    ? Math.max(0.75, Math.min(28, Number((step * 0.56).toFixed(2))))
    : 28;
  const barRadius = Math.min(4, Number((barWidth / 2).toFixed(2)));
  const pointRadius = data.length > 60 ? 1.5 : data.length > 31 ? 2.5 : 4;
  const maxVisibleTicks = Math.max(2, Math.floor(plotWidth / 56));
  const tickStride = data.length <= maxVisibleTicks
    ? 1
    : Math.ceil((data.length - 1) / Math.max(1, maxVisibleTicks - 1));
  const minFinalTickGapPx = 44;
  const revenuePoints = data.map((item, index) => {
    const x = padding.left + (data.length > 1 ? plotInset + index * step : chartWidth / 2);
    const y = padding.top + chartHeight - (Number(item.revenue || 0) / maxRevenue) * chartHeight;
    return { x, y, item };
  });
  const path = revenuePoints.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  const hoveredPoint = hoveredIndex === null ? null : revenuePoints[hoveredIndex];

  return (
    <div className="admin-dashboard__trendChartScroll">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={labels.salesTrendChart}
        className="admin-dashboard__trendChart"
        onMouseLeave={() => setHoveredIndex(null)}
      >
        <line x1={padding.left} y1={padding.top} x2={padding.left} y2={padding.top + chartHeight} stroke="#d9d9d9" />
        <line
          x1={padding.left + chartWidth}
          y1={padding.top}
          x2={padding.left + chartWidth}
          y2={padding.top + chartHeight}
          stroke="#d9d9d9"
          data-testid="trend-right-y-axis-line"
        />
        <line x1={padding.left} y1={padding.top + chartHeight} x2={padding.left + chartWidth} y2={padding.top + chartHeight} stroke="#d9d9d9" />
        {yAxisTicks.map(({ ratio, label }) => {
          const y = padding.top + chartHeight - ratio * chartHeight;
          return (
            <g key={`left-${ratio}`}>
              <line x1={padding.left} y1={y} x2={padding.left + chartWidth} y2={y} stroke="#f2f2f2" />
              <text x={padding.left - 10} y={y + 4} textAnchor="end" fontSize="11" fill="#595959">
                {label}
              </text>
            </g>
          );
        })}
        <g data-testid="trend-right-y-axis">
          {orderAxisTicks.map(({ ratio, label }) => {
            const y = padding.top + chartHeight - ratio * chartHeight;
            return (
              <text
                key={`right-${ratio}`}
                x={padding.left + chartWidth + 8}
                y={y + 4}
                textAnchor="start"
                fontSize="12"
                fill="#3f5147"
              >
                {label}
              </text>
            );
          })}
        </g>
        {data.map((item, index) => {
          const x = padding.left + (data.length > 1 ? plotInset + index * step : chartWidth / 2);
          const barHeight = (Number(item.orders || 0) / maxOrders) * chartHeight;
          const isLast = index === data.length - 1;
          const tooCloseToLast = !isLast && data.length > 1 && (data.length - 1 - index) * step < minFinalTickGapPx;
          const showDateTick = index === 0 || isLast || (index % tickStride === 0 && !tooCloseToLast);
          return (
            <g key={item.date}>
              <rect
                x={x - barWidth / 2}
                y={padding.top + chartHeight - barHeight}
                width={barWidth}
                height={barHeight}
                rx={barRadius}
                fill="#91caff"
                data-testid="trend-chart-bar"
              />
              {showDateTick ? (
                <text x={x} y={height - 16} textAnchor="middle" fontSize="12" fill="#3f5147" data-testid="trend-chart-x-tick">
                  {item.date.slice(5)}
                </text>
              ) : null}
            </g>
          );
        })}
        <path d={path} fill="none" stroke="#ee4d2d" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {revenuePoints.map((point) => (
          <g key={point.item.date}>
            <circle cx={point.x} cy={point.y} r={pointRadius} fill="#ee4d2d" />
            <title>{`${point.item.date}: ${formatMoney(Number(point.item.revenue || 0))} / ${point.item.orders} ${labels.orderUnit}`}</title>
          </g>
        ))}
        {hoveredPoint ? (
          <g pointerEvents="none" data-testid="trend-chart-tooltip">
            <line
              x1={hoveredPoint.x}
              y1={padding.top}
              x2={hoveredPoint.x}
              y2={padding.top + chartHeight}
              stroke="#595959"
              strokeDasharray="4 4"
            />
            <circle cx={hoveredPoint.x} cy={hoveredPoint.y} r={6} fill="#fff" stroke="#ee4d2d" strokeWidth="3" />
            {(() => {
              const dateLine = hoveredPoint.item.date;
              const revenueLine = `${labels.revenue}: ${formatMoney(Number(hoveredPoint.item.revenue || 0))}`;
              const ordersLine = `${labels.orders}: ${hoveredPoint.item.orders} ${labels.orderUnit}`;
              const maxLineWidth = Math.max(
                estimateSvgTextWidth(dateLine),
                estimateSvgTextWidth(revenueLine),
                estimateSvgTextWidth(ordersLine),
              );
              const tooltipWidth = Math.min(width - 16, Math.max(184, Math.ceil(maxLineWidth) + 28));
              const tooltipHeight = 76;
              const tooltipX = Math.min(Math.max(hoveredPoint.x - tooltipWidth / 2, 8), width - tooltipWidth - 8);
              const tooltipY = Math.max(8, hoveredPoint.y - tooltipHeight - 14);
              return (
                <g>
                  <rect
                    x={tooltipX}
                    y={tooltipY}
                    width={tooltipWidth}
                    height={tooltipHeight}
                    rx={8}
                    fill="#ffffff"
                    stroke="#eee4d3"
                    filter="drop-shadow(0 4px 10px rgba(0,0,0,0.12))"
                    data-testid="trend-chart-tooltip-box"
                  />
                  <text x={tooltipX + 12} y={tooltipY + 22} fontSize="12" fontWeight="700" fill="#173f2b">
                    {dateLine}
                  </text>
                  <text x={tooltipX + 12} y={tooltipY + 44} fontSize="12" fill="#c2410c">
                    {revenueLine}
                  </text>
                  <text x={tooltipX + 12} y={tooltipY + 64} fontSize="12" fill="#0958d9">
                    {ordersLine}
                  </text>
                </g>
              );
            })()}
          </g>
        ) : null}
        {revenuePoints.map((point, index) => {
          const hitLeft = revenuePoints.length === 1
            ? padding.left
            : index === 0
              ? padding.left
              : (revenuePoints[index - 1].x + point.x) / 2;
          const hitRight = revenuePoints.length === 1
            ? padding.left + chartWidth
            : index === revenuePoints.length - 1
              ? padding.left + chartWidth
              : (point.x + revenuePoints[index + 1].x) / 2;
          const hitWidth = Math.max(1, hitRight - hitLeft);
          return (
            <rect
              key={`hit-${point.item.date}`}
              x={hitLeft}
              y={padding.top}
              width={hitWidth}
              height={chartHeight}
              fill="transparent"
              tabIndex={0}
              role="button"
              aria-label={`${point.item.date}: ${formatMoney(Number(point.item.revenue || 0))}, ${point.item.orders} ${labels.orderUnit}`}
              onMouseEnter={() => setHoveredIndex(index)}
              onClick={() => setHoveredIndex(index)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setHoveredIndex(index);
                }
                if (event.key === 'Escape') {
                  setHoveredIndex(null);
                }
              }}
              onFocus={() => setHoveredIndex(index)}
              onBlur={() => setHoveredIndex(null)}
            />
          );
        })}
      </svg>
      <ShopSpace size="large" className="admin-dashboard__chartLegend">
        <ShopSpace><span className="admin-dashboard__legendSwatch admin-dashboard__legendSwatch--orders" />{labels.orders}</ShopSpace>
        <ShopSpace><span className="admin-dashboard__legendSwatch admin-dashboard__legendSwatch--revenue" />{labels.revenue}</ShopSpace>
      </ShopSpace>
    </div>
  );
};

const TrendChart = React.memo(TrendChartComponent);
TrendChart.displayName = 'TrendChart';

type DonutChartTone = 'pending-payment' | 'pending-shipment' | 'shipped' | 'completed' | 'cancelled';

type DonutChartProps = {
  data: Array<{ label: string; value: number; color: string; tone: DonutChartTone }>;
  labels: {
    noOrderData: string;
    orderStatusChart: string;
    orderUnit: string;
  };
};

const DonutChartComponent: React.FC<DonutChartProps> = ({ data, labels }) => {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (!total) {
    return <div className="admin-dashboard__chartEmpty admin-dashboard__chartEmpty--compact">{labels.noOrderData}</div>;
  }
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const activeItem = activeIndex !== null ? data[activeIndex] || null : null;
  const activePercent = activeItem ? Math.round((activeItem.value / total) * 100) : null;

  return (
    <ShopSpace align="center" className="admin-dashboard__donutChart">
      <svg
        width="136"
        height="136"
        viewBox="0 0 136 136"
        role="img"
        aria-label={labels.orderStatusChart}
        className="admin-dashboard__donutSvg"
        onMouseLeave={() => setActiveIndex(null)}
      >
        <circle cx="68" cy="68" r={radius} fill="none" stroke="#f0f0f0" strokeWidth="18" />
        {data.reduce<React.ReactNode[]>((circles, item, index) => {
          if (item.value <= 0) return circles;
          const dash = (item.value / total) * circumference;
          const isActive = activeIndex === index;
          const isDimmed = activeIndex !== null && !isActive;
          const percent = Math.round((item.value / total) * 100);
          circles.push(
            <circle
              key={item.label}
              cx="68"
              cy="68"
              r={radius}
              fill="none"
              stroke={item.color}
              strokeWidth={isActive ? 22 : 18}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              strokeLinecap="round"
              transform="rotate(-90 68 68)"
              className={`admin-dashboard__donutSegment${isActive ? ' admin-dashboard__donutSegment--active' : ''}${isDimmed ? ' admin-dashboard__donutSegment--dimmed' : ''}`}
              tabIndex={0}
              role="button"
              aria-label={`${item.label}: ${item.value} (${percent}%)`}
              onMouseEnter={() => setActiveIndex(index)}
              onFocus={() => setActiveIndex(index)}
              onBlur={() => setActiveIndex((current) => (current === index ? null : current))}
              onClick={() => setActiveIndex((current) => (current === index ? null : index))}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setActiveIndex((current) => (current === index ? null : index));
                }
                if (event.key === 'Escape') {
                  setActiveIndex(null);
                }
              }}
            />,
          );
          offset += dash;
          return circles;
        }, [])}
        <text x="68" y="64" textAnchor="middle" fontSize="20" fontWeight="700" fill="#222">
          {activeItem ? activeItem.value : total}
        </text>
        <text x="68" y="82" textAnchor="middle" fontSize="12" fill="#3f5147">
          {activeItem && activePercent !== null ? `${activePercent}%` : labels.orderUnit}
        </text>
      </svg>
      <div className="admin-dashboard__donutLegend" role="list">
        {data.map((item, index) => {
          const isActive = activeIndex === index;
          const isDimmed = activeIndex !== null && !isActive;
          const percent = Math.round((item.value / total) * 100);
          return (
            <div key={item.label} role="listitem">
              <button
                type="button"
                className={`admin-dashboard__donutLegendItem${isActive ? ' admin-dashboard__donutLegendItem--active' : ''}${isDimmed ? ' admin-dashboard__donutLegendItem--dimmed' : ''}`}
                aria-pressed={isActive}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex((current) => (current === index ? null : current))}
                onFocus={() => setActiveIndex(index)}
                onBlur={() => setActiveIndex((current) => (current === index ? null : current))}
                onClick={() => setActiveIndex((current) => (current === index ? null : index))}
              >
                <span className={`admin-dashboard__donutSwatch admin-dashboard__donutSwatch--${item.tone}`} />
                <span className="admin-dashboard__donutLegendLabel">{item.label}</span>
                <strong className="admin-dashboard__donutLegendValue">{item.value}</strong>
                <span className="admin-dashboard__donutLegendPercent">{percent}%</span>
              </button>
            </div>
          );
        })}
      </div>
    </ShopSpace>
  );
};

const DonutChart = React.memo(DonutChartComponent);
DonutChart.displayName = 'DonutChart';

const DASHBOARD_TREND_RANGES = [7, 14, 30, 90] as const;
type DashboardTrendRange = (typeof DASHBOARD_TREND_RANGES)[number];
type DashboardOpsTab = 'actions' | 'returns' | 'sla';
type CustomDateRange = { startDate: string; endDate: string };

const MAX_CUSTOM_RANGE_DAYS = 365;
const ABANDONED_STALE_WINDOW_PRESETS = [
  { hours: 6, labelKey: 'pages.adminDashboard.abandonedWindow6h' },
  { hours: 24, labelKey: 'pages.adminDashboard.abandonedWindow24h' },
  { hours: 72, labelKey: 'pages.adminDashboard.abandonedWindow72h' },
  { hours: 168, labelKey: 'pages.adminDashboard.abandonedWindow7d' },
] as const;

const getInclusiveRangeDays = (startDate: string, endDate: string): number => {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;
  return Math.floor(Math.abs(endMs - startMs) / 86_400_000) + 1;
};

const escapeDashboardCsvCell = (value: string | number | null | undefined): string => {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const AdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user, token, loading: authLoading } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [trendDays, setTrendDays] = useState<DashboardTrendRange>(7);
  const [customRangeOpen, setCustomRangeOpen] = useState(false);
  const [draftStartDate, setDraftStartDate] = useState('');
  const [draftEndDate, setDraftEndDate] = useState('');
  const [appliedCustomRange, setAppliedCustomRange] = useState<CustomDateRange | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [activeOpsTab, setActiveOpsTab] = useState<DashboardOpsTab>('actions');
  const [loadError, setLoadError] = useState('');
  const [deferredPanelsReady, setDeferredPanelsReady] = useState(false);
  const {
    role: currentRole,
    permissions: adminPermissions,
    loaded: permissionsReady,
  } = useAdminPermissions();
  const [loyaltySummary, setLoyaltySummary] = useState<AdminLoyaltySummary | null>(null);
  const [returnAnalytics, setReturnAnalytics] = useState<ReturnAnalyticsResponse | null>(null);
  const [abandonedWindowHours, setAbandonedWindowHours] = useState<number>(24);
  const [abandonedCartOverride, setAbandonedCartOverride] = useState<AbandonedCartInsights | null>(null);
  const [abandonedLoading, setAbandonedLoading] = useState(false);
  const [abandonedRemindLoading, setAbandonedRemindLoading] = useState<'dryRun' | 'send' | null>(null);
  const [abandonedRemindConfirmOpen, setAbandonedRemindConfirmOpen] = useState(false);
  const [exportingReturnsCsv, setExportingReturnsCsv] = useState(false);
  const { t, language } = useLanguage();
  const { formatMoney } = useMarket();
  const effectiveRole = (!token || !isAdminRole(user?.role))
    ? ''
    : getEffectiveRole(currentRole || user?.role);
  const isSuperAdmin = isSuperAdminRole(effectiveRole);
  const canSee = useCallback(
    (permission: string) => ((!token || !isAdminRole(user?.role))
      ? false
      : hasAdminPermission(adminPermissions, effectiveRole, permission)),
    [adminPermissions, effectiveRole, token, user?.role],
  );
  const canSeeOrders = canSee('orders');
  const canSeeProducts = canSee('products');
  const canSeeInventory = canSee('products') || canSee('inventory');
  const canSeeAuditLogs = canSee('audit-logs');
  const canSeeUsers = canSee('users');
  const canSeeLoyaltyPage = canSee(LOYALTY_PAGE_PERMISSION);
  const canSeeLoyalty = canSeeUsers || canSeeLoyaltyPage;
  const canRemindAbandonedCarts = canSee('dashboard');
  const formatOrderStatusLabel = (status?: string) => {
    const rawStatus = String(status || '').trim();
    const normalizedStatus = normalizeStatusCode(rawStatus);
    if (!normalizedStatus) return t('common.unknown');
    if (ORDER_STATUS_LABEL_KEYS.has(normalizedStatus)) return t(`status.${normalizedStatus}`);
    return rawStatus;
  };
  const getOrderStatusColor = (status?: string) => {
    const normalizedStatus = normalizeStatusCode(status);
    if (!ORDER_STATUS_LABEL_KEYS.has(normalizedStatus)) return 'default';
    return statusColors[normalizedStatus] || 'default';
  };
  const paymentRefundCopy = {
    title: t('pages.adminDashboard.paymentReturnOps.title'),
    subtitle: t('pages.adminDashboard.paymentReturnOps.subtitle'),
    pendingPayment: t('pages.adminDashboard.paymentReturnOps.pendingPayment'),
    returnRequested: t('pages.adminDashboard.paymentReturnOps.returnRequested'),
    returnApproved: t('pages.adminDashboard.paymentReturnOps.returnApproved'),
    returnShipped: t('pages.adminDashboard.paymentReturnOps.returnShipped'),
    refunding: t('pages.adminDashboard.paymentReturnOps.refunding'),
    refunded: t('pages.adminDashboard.paymentReturnOps.refunded'),
    paymentAction: t('pages.adminDashboard.paymentReturnOps.paymentAction'),
    returnAction: t('pages.adminDashboard.paymentReturnOps.returnAction'),
    auditAction: t('pages.adminDashboard.paymentReturnOps.auditAction'),
    providerReadinessAction: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'),
    healthReady: t('pages.adminDashboard.paymentReturnOps.healthReady'),
    healthWatch: t('pages.adminDashboard.paymentReturnOps.healthWatch'),
    healthRisk: t('pages.adminDashboard.paymentReturnOps.healthRisk'),
    guideTitle: t('pages.adminDashboard.paymentReturnOps.guideTitle'),
    guideText: t('pages.adminDashboard.paymentReturnOps.guideText'),
  };
  const slaCopy = {
    title: t('pages.adminDashboard.operationsSla.title'),
    subtitle: t('pages.adminDashboard.operationsSla.subtitle'),
    healthy: t('pages.adminDashboard.operationsSla.healthy'),
    watch: t('pages.adminDashboard.operationsSla.watch'),
    risk: t('pages.adminDashboard.operationsSla.risk'),
    stalePendingPayment: t('pages.adminDashboard.operationsSla.stalePendingPayment'),
    delayedShipment: t('pages.adminDashboard.operationsSla.delayedShipment'),
    returnAwaitingShipment: t('pages.adminDashboard.operationsSla.returnAwaitingShipment'),
    refundDue: t('pages.adminDashboard.operationsSla.refundDue'),
    stalePendingPaymentText: t('pages.adminDashboard.operationsSla.stalePendingPaymentText'),
    delayedShipmentText: t('pages.adminDashboard.operationsSla.delayedShipmentText'),
    returnAwaitingShipmentText: t('pages.adminDashboard.operationsSla.returnAwaitingShipmentText'),
    refundDueText: t('pages.adminDashboard.operationsSla.refundDueText'),
  };
  const dashboardPageLabel = t('pages.adminDashboard.title');
  const commercialReadinessTitle = t('pages.adminDashboard.commercialReadiness.title');
  const actionCenterLabel = t('pages.adminDashboard.actionCenterTitle');
  const dashboardDrilldownLabel = (section: string, label: string, value: number | string) => `${section}: ${label} (${value})`;
  const donutChartLabels = useMemo<DonutChartProps['labels']>(() => ({
    noOrderData: t('pages.adminDashboard.noOrderData'),
    orderStatusChart: t('pages.adminDashboard.orderStatusChart'),
    orderUnit: t('pages.adminDashboard.orderUnit'),
  }), [t]);
  const trendChartLabels = useMemo<TrendChartProps['labels']>(() => ({
    noTrendData: t('pages.adminDashboard.noTrendData'),
    salesTrendChart: t('pages.adminDashboard.salesTrendChart'),
    orders: t('pages.adminDashboard.orders'),
    revenue: t('pages.adminDashboard.revenue'),
    orderUnit: t('pages.adminDashboard.orderUnit'),
  }), [t]);
  const statusChartData = useMemo<DonutChartProps['data']>(() => {
    if (!stats) return [];
    return [
      { label: t('status.PENDING_PAYMENT'), value: Number(stats.pendingPaymentOrders || 0), color: '#faad14', tone: 'pending-payment' },
      { label: t('status.PENDING_SHIPMENT'), value: Number(stats.pendingShipmentOrders || 0), color: '#1677ff', tone: 'pending-shipment' },
      { label: t('status.SHIPPED'), value: Number(stats.shippedOrders || 0), color: '#13c2c2', tone: 'shipped' },
      { label: t('status.COMPLETED'), value: Number(stats.completedOrders || 0), color: '#52c41a', tone: 'completed' },
      { label: t('status.CANCELLED'), value: Number(stats.cancelledOrders || 0), color: '#ff4d4f', tone: 'cancelled' },
    ];
  }, [stats, t]);
  const salesTrendData = useMemo<TrendChartProps['data']>(
    () => stats?.salesTrend || EMPTY_SALES_TREND,
    [stats?.salesTrend],
  );

  const accessDeniedHandledRef = useRef(false);
  const mountedRef = useRef(true);
  const abandonedRemindLockRef = useRef(false);
  const dashboardAbortRef = useRef<AbortController | null>(null);
  const abandonedAbortRef = useRef<AbortController | null>(null);
  const abandonedWindowHoursRef = useRef<number>(24);
  const hasLoadedStatsRef = useRef(false);
  const lastSuccessfulRangeRef = useRef<{ trendDays: DashboardTrendRange; appliedCustomRange: CustomDateRange | null }>({
    trendDays: 7,
    appliedCustomRange: null,
  });
  const skipNextFetchRef = useRef(false);

  const fetchAbandonedCarts = useCallback(async (hours: number, options?: { silentError?: boolean }) => {
    if (typeof adminApi.getAbandonedCarts !== 'function') return;
    abandonedAbortRef.current?.abort();
    const abortController = createApiAbortController();
    abandonedAbortRef.current = abortController;
    setAbandonedLoading(true);
    try {
      const res = await adminApi.getAbandonedCarts(hours, 10, { signal: abortController.signal });
      if (abortController.signal.aborted || abandonedAbortRef.current !== abortController) return;
      setAbandonedCartOverride(res.data || null);
    } catch (error: unknown) {
      if (abortController.signal.aborted || abandonedAbortRef.current !== abortController) return;
      if (options?.silentError) {
        reportNonBlockingError('AdminDashboard.refreshAbandonedCarts', error);
      } else {
        message.error(getApiErrorMessage(error, t('pages.adminDashboard.loadFailed'), language));
      }
    } finally {
      if (abandonedAbortRef.current === abortController) {
        abandonedAbortRef.current = null;
      }
      if (!abortController.signal.aborted) {
        setAbandonedLoading(false);
      }
    }
  }, [language, t]);

  useEffect(() => {
    if (authLoading || !token || !isAdminRole(user?.role)) {
      setReturnAnalytics(null);
      return;
    }
    if (typeof adminApi.getReturnAnalytics !== 'function') {
      setReturnAnalytics(null);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    const requestParams = appliedCustomRange
      ? { startDate: appliedCustomRange.startDate, endDate: appliedCustomRange.endDate, limit: 5 }
      : { days: trendDays, limit: 5 };
    const request = adminApi.getReturnAnalytics(requestParams, { signal: abortController.signal });
    if (!request || typeof request.then !== 'function') {
      setReturnAnalytics(null);
      return;
    }
    request
      .then((res) => {
        if (disposed || abortController.signal.aborted) return;
        setReturnAnalytics(res?.data || null);
      })
      .catch((error: unknown) => {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('AdminDashboard.loadReturnAnalytics', error);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [appliedCustomRange, authLoading, reloadTick, token, trendDays, user?.role]);

  useEffect(() => {
    if (authLoading || !token || !isAdminRole(user?.role) || !permissionsReady || !canSeeLoyalty) {
      setLoyaltySummary(null);
      return;
    }
    if (typeof adminApi.getLoyaltySummary !== 'function') {
      setLoyaltySummary(null);
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    adminApi.getLoyaltySummary({ signal: abortController.signal })
      .then((res) => {
        if (disposed || abortController.signal.aborted) return;
        setLoyaltySummary(res.data || null);
      })
      .catch((error: unknown) => {
        if (disposed || abortController.signal.aborted) return;
        reportNonBlockingError('AdminDashboard.loadLoyaltySummary', error);
        setLoyaltySummary(null);
      });
    return () => {
      disposed = true;
      abortController.abort();
    };
  }, [authLoading, canSeeLoyalty, permissionsReady, token, user?.role]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abandonedRemindLockRef.current = false;
      abandonedAbortRef.current?.abort();
      abandonedAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    let disposed = false;
    const abortController = createApiAbortController();
    dashboardAbortRef.current?.abort();
    dashboardAbortRef.current = abortController;
    const fetchStats = async () => {
      if (authLoading) return;
      if (!token || !isAdminRole(user?.role)) {
        // Bail out after one denial update so unstable translator identities
        // (or repeated navigate calls) cannot max out the update depth.
        if (!accessDeniedHandledRef.current) {
          accessDeniedHandledRef.current = true;
          setStats(null);
          setLoadError(t('adminLayout.noPermission'));
          setLoading(false);
          setRangeLoading(false);
          navigate('/', { replace: true });
        }
        return;
      }
      accessDeniedHandledRef.current = false;
      if (hasLoadedStatsRef.current) {
        setRangeLoading(true);
      }
      try {
        const fetchDashboard = async () => {
          if (appliedCustomRange) {
            return adminApi.getDashboard({
              startDate: appliedCustomRange.startDate,
              endDate: appliedCustomRange.endDate,
              signal: abortController.signal,
            });
          }
          const res = await adminApi.getDashboard({ days: trendDays, signal: abortController.signal });
          return res;
        };
        const res = await fetchDashboard();
        if (disposed || abortController.signal.aborted || dashboardAbortRef.current !== abortController) return;
        hasLoadedStatsRef.current = true;
        lastSuccessfulRangeRef.current = { trendDays, appliedCustomRange };
        setStats(res.data);
        setLoadError('');
        const activeStaleHours = abandonedWindowHoursRef.current;
        if (activeStaleHours !== 24) {
          void fetchAbandonedCarts(activeStaleHours, { silentError: true });
        } else {
          setAbandonedCartOverride(null);
        }
      } catch (error: unknown) {
        if (disposed || abortController.signal.aborted || dashboardAbortRef.current !== abortController) return;
        const errorMessage = getApiErrorMessage(error, t('pages.adminDashboard.loadFailed'), language);
        setLoadError(errorMessage);
        if (hasLoadedStatsRef.current) {
          message.warning(t('pages.adminDashboard.staleDataWarning'));
          const previousRange = lastSuccessfulRangeRef.current;
          const customChanged = (appliedCustomRange?.startDate || '') !== (previousRange.appliedCustomRange?.startDate || '')
            || (appliedCustomRange?.endDate || '') !== (previousRange.appliedCustomRange?.endDate || '');
          const daysChanged = trendDays !== previousRange.trendDays;
          if (customChanged || daysChanged) {
            skipNextFetchRef.current = true;
            setAppliedCustomRange(previousRange.appliedCustomRange);
            setTrendDays(previousRange.trendDays);
          }
        }
      } finally {
        if (dashboardAbortRef.current === abortController) {
          dashboardAbortRef.current = null;
        }
        if (!disposed && !abortController.signal.aborted) {
          setLoading(false);
          setRangeLoading(false);
        }
      }
    };
    fetchStats();
    return () => {
      disposed = true;
      if (dashboardAbortRef.current === abortController) {
        dashboardAbortRef.current = null;
      }
      abortController.abort();
    };
  }, [appliedCustomRange, authLoading, fetchAbandonedCarts, language, navigate, reloadTick, t, token, trendDays, user?.role]);

  useEffect(() => {
    if (!stats) {
      setDeferredPanelsReady(false);
      return;
    }

    let task: ScheduledIdleTask | null = scheduleIdleTask(() => {
      setDeferredPanelsReady(true);
    }, 900);

    return () => {
      if (task) {
        cancelIdleTask(task);
        task = null;
      }
    };
  }, [stats]);

  const handleRetryLoad = useCallback(() => {
    setLoading(true);
    setLoadError('');
    setReloadTick((prev) => prev + 1);
  }, []);

  if (loading) {
    return (
      <div
        className="admin-dashboard__loading admin-dashboard__loading--skeleton"
        data-testid="admin-dashboard-loading-skeleton"
      >
        <ShopSkeleton
          active
          title={{ width: '36%' }}
          paragraph={{ rows: 4 }}
          aria-label={`${t('pages.adminDashboard.title')}: ${t('common.loading')}`}
        />
        <div className="admin-dashboard__loadingGrid" aria-hidden="true">
          {[0, 1, 2, 3].map((slot) => (
            <div key={slot} className="admin-dashboard__loadingCard" />
          ))}
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="admin-dashboard__error" data-admin-dashboard-load-recovery="true">
        <PageError
          title={t('pages.adminDashboard.loadFailed')}
          description={loadError || t('pages.adminDashboard.loadFailed')}
          actions={[
            {
              key: 'retry',
              label: t('pages.adminDashboard.retryLoad'),
              onClick: handleRetryLoad,
              type: 'primary',
            },
            ...(canSeeOrders ? [{
              key: 'orders',
              label: t('pages.adminDashboard.orders'),
              onClick: () => navigate('/admin/orders'),
              type: 'default' as const,
            }] : []),
            ...(isSuperAdmin ? [{
              key: 'system',
              label: t('pages.adminDashboard.paymentReturnOps.providerReadinessAction'),
              onClick: () => navigate('/admin/system'),
              type: 'default' as const,
            }] : []),
            ...(canSeeProducts ? [{
              key: 'products',
              label: t('pages.adminDashboard.products'),
              onClick: () => navigate('/admin/products'),
              type: 'default' as const,
            }] : []),
          ]}
        />
      </div>
    );
  }

  const recentOrderColumns = [
    { title: t('pages.adminOrders.orderId'), dataIndex: 'id', key: 'id', width: 80 },
    { title: t('common.userId'), dataIndex: 'userId', key: 'userId', width: 80 },
    {
      title: t('common.amount'),
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      render: (v: number) => <span className="commerce-money commerce-money--emphasis">{formatMoney(v)}</span>,
    },
    {
      title: t('common.status'),
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => <ShopTag color={getOrderStatusColor(s)}>{formatOrderStatusLabel(s)}</ShopTag>,
    },
    {
      title: t('common.time'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (v: string) => formatSafeDateTime(v, language === 'zh' ? 'zh-CN' : language === 'es' ? 'es-MX' : 'en-US', '-'),
    },
    ...(canSeeOrders ? [{
      title: t('common.actions'),
      key: 'orderDrilldown',
      width: 112,
      render: (_value: unknown, record: Order) => {
        const keyword = String(record.orderNo || record.id);
        return (
          <ShopButton
            size="small"
            type="link"
            className="admin-dashboard__panelAction"
            aria-label={`${t('pages.adminDashboard.viewOrderAction')}: ${keyword}`}
            onClick={() => navigate(`/admin/orders?keyword=${encodeURIComponent(keyword)}`)}
          >
            {t('pages.adminDashboard.viewOrderAction')}
          </ShopButton>
        );
      },
    }] : []),
  ];

  let maxPaymentCount = 1;
  Object.values(stats.paymentMethodBreakdown || {}).forEach((count) => {
    maxPaymentCount = Math.max(maxPaymentCount, Number(count) || 0);
  });
  const shippedOrders = Number(stats.shippedOrders || 0);
  const ordersWithTracking = Number(stats.ordersWithTracking || 0);
  const trackingCoverage = shippedOrders ? Math.min(100, Math.round((ordersWithTracking / shippedOrders) * 100)) : 0;
  const pendingShipmentOrders = Number(stats.pendingShipmentOrders || 0);
  const pendingPaymentOrders = Number(stats.pendingPaymentOrders || 0);
  const lowStockProducts = Number(stats.lowStockProducts || 0);
  const missingTrackingOrders = Number(stats.ordersWithoutTracking || 0);
  const returnRequestedOrders = Number(stats.orderStatusBreakdown?.RETURN_REQUESTED || 0);
  const returnApprovedOrders = Number(stats.orderStatusBreakdown?.RETURN_APPROVED || 0);
  const returnShippedOrders = Number(stats.orderStatusBreakdown?.RETURN_SHIPPED || 0);
  const returnedOrders = Number(stats.orderStatusBreakdown?.RETURNED || 0);
  const refundedOrders = Number(stats.refundedOrders || returnedOrders || 0);
  const refundedAmount = Number(stats.refundedAmount || 0);
  const netRevenue = Number(stats.netRevenue ?? stats.totalRevenue ?? 0);
  const refundRate = Number(stats.refundRate || 0);
  const refundingPayments = Number(stats.refundingPayments || 0);
  const paymentReturnRiskScore = pendingPaymentOrders + returnRequestedOrders * 2 + returnApprovedOrders * 2 + returnShippedOrders * 3 + refundingPayments * 4;
  const paymentReturnHealth = paymentReturnRiskScore === 0
    ? paymentRefundCopy.healthReady
    : paymentReturnRiskScore >= 6
      ? paymentRefundCopy.healthRisk
      : paymentRefundCopy.healthWatch;
  const paymentReturnCards = [
    {
      key: 'return-requested',
      value: returnRequestedOrders,
      label: paymentRefundCopy.returnRequested,
      tone: returnRequestedOrders > 0 ? 'warning' : 'ready',
      target: '/admin/orders?status=RETURN_REQUESTED',
    },
    {
      key: 'return-approved',
      value: returnApprovedOrders,
      label: paymentRefundCopy.returnApproved,
      tone: returnApprovedOrders > 0 ? 'info' : 'ready',
      target: '/admin/orders?status=RETURN_APPROVED',
    },
    {
      key: 'return-shipped',
      value: returnShippedOrders,
      label: paymentRefundCopy.returnShipped,
      tone: returnShippedOrders > 0 ? 'danger' : 'ready',
      target: '/admin/orders?status=RETURN_SHIPPED',
    },
    {
      key: 'refunding',
      value: refundingPayments,
      label: paymentRefundCopy.refunding,
      tone: refundingPayments > 0 ? 'danger' : 'ready',
      target: '/admin/orders?quick=REFUNDING',
    },
    {
      key: 'returned',
      value: refundedOrders,
      label: paymentRefundCopy.refunded,
      tone: 'ready',
      target: '/admin/orders?quick=REFUNDED',
    },
  ];
  const operationsSlaRisks = stats.operationsSlaRisks || {};
  const operationsSlaRiskTotal = Number(stats.operationsSlaRiskTotal || 0);
  const operationsSlaHealth = operationsSlaRiskTotal === 0
    ? slaCopy.healthy
    : operationsSlaRiskTotal >= 4
      ? slaCopy.risk
      : slaCopy.watch;
  const operationsSlaCards = [
    {
      key: 'stale-pending-payment',
      value: Number(operationsSlaRisks.stalePendingPayment || 0),
      title: slaCopy.stalePendingPayment,
      text: slaCopy.stalePendingPaymentText,
      target: '/admin/orders?quick=SLA_OVERDUE_PAYMENT',
      tone: Number(operationsSlaRisks.stalePendingPayment || 0) > 0 ? 'warning' : 'ready',
    },
    {
      key: 'delayed-shipment',
      value: Number(operationsSlaRisks.delayedShipment || 0),
      title: slaCopy.delayedShipment,
      text: slaCopy.delayedShipmentText,
      target: '/admin/orders?quick=SLA_OVERDUE_SHIPMENT',
      tone: Number(operationsSlaRisks.delayedShipment || 0) > 0 ? 'danger' : 'ready',
    },
    {
      key: 'return-awaiting-shipment',
      value: Number(operationsSlaRisks.returnAwaitingShipment || 0),
      title: slaCopy.returnAwaitingShipment,
      text: slaCopy.returnAwaitingShipmentText,
      target: '/admin/orders?quick=SLA_OVERDUE_RETURN_APPROVED',
      tone: Number(operationsSlaRisks.returnAwaitingShipment || 0) > 0 ? 'info' : 'ready',
    },
    {
      key: 'refund-due',
      value: Number(operationsSlaRisks.refundDue || 0),
      title: slaCopy.refundDue,
      text: slaCopy.refundDueText,
      target: '/admin/orders?quick=SLA_OVERDUE_RETURN_SHIPPED',
      tone: Number(operationsSlaRisks.refundDue || 0) > 0 ? 'danger' : 'ready',
    },
  ];
  const operationalActions = [
    {
      key: 'payment',
      value: pendingPaymentOrders,
      title: t('pages.adminDashboard.actionPendingPayment'),
      text: t('pages.adminDashboard.actionPendingPaymentText'),
      tone: pendingPaymentOrders > 0 ? 'warning' : 'calm',
      target: '/admin/orders?status=PENDING_PAYMENT',
      canNavigate: canSeeOrders,
    },
    {
      key: 'shipment',
      value: pendingShipmentOrders,
      title: t('pages.adminDashboard.actionPendingShipment'),
      text: t('pages.adminDashboard.actionPendingShipmentText'),
      tone: pendingShipmentOrders > 0 ? 'info' : 'calm',
      target: '/admin/orders?status=PENDING_SHIPMENT',
      canNavigate: canSeeOrders,
    },
    {
      key: 'stock',
      value: lowStockProducts,
      title: t('pages.adminDashboard.actionLowStock'),
      text: t('pages.adminDashboard.actionLowStockText'),
      tone: lowStockProducts > 0 ? 'danger' : 'calm',
      target: '/admin/inventory?level=low',
      canNavigate: canSeeInventory,
    },
    {
      key: 'tracking',
      value: missingTrackingOrders,
      title: t('pages.adminDashboard.actionMissingTracking'),
      text: t('pages.adminDashboard.actionMissingTrackingText'),
      tone: missingTrackingOrders > 0 ? 'warning' : 'calm',
      target: '/admin/orders?quick=MISSING_TRACKING',
      canNavigate: canSeeOrders,
    },
    {
      key: 'refunds',
      value: refundedOrders,
      title: t('pages.adminDashboard.actionRefunds'),
      text: t('pages.adminDashboard.actionRefundsText', { amount: formatMoney(refundedAmount) }),
      tone: refundedOrders > 0 ? 'warning' : 'calm',
      target: '/admin/audit-logs?view=refunds',
      canNavigate: canSeeAuditLogs,
    },
  ];
  let openActionCount = 0;
  operationalActions.forEach((item) => {
    if (item.value > 0) openActionCount += 1;
  });
  const commercialRiskTotal = openActionCount + paymentReturnRiskScore + operationsSlaRiskTotal;
  const commercialReadinessScore = Math.max(0, Math.min(100, 100 - Math.min(100, commercialRiskTotal * 8)));
  const commercialReadinessTone = commercialReadinessScore >= 85 ? 'ready' : commercialReadinessScore >= 65 ? 'watch' : 'risk';
  const commercialReadinessLabel = t(`pages.adminDashboard.commercialReadiness.${commercialReadinessTone}`);
  const commercialReadinessItems = [
    {
      key: 'payment',
      icon: <ShopIcon path={SI.wallet} />,
      label: t('pages.adminDashboard.commercialReadiness.payment'),
      value: pendingPaymentOrders,
      target: '/admin/orders?status=PENDING_PAYMENT',
      tone: pendingPaymentOrders > 0 ? 'watch' : 'ready',
      canNavigate: canSeeOrders,
    },
    {
      key: 'fulfillment',
      icon: <ShopIcon path={SI.truck} />,
      label: t('pages.adminDashboard.commercialReadiness.fulfillment'),
      value: pendingShipmentOrders,
      target: '/admin/orders?status=PENDING_SHIPMENT',
      tone: pendingShipmentOrders > 0 ? 'risk' : 'ready',
      canNavigate: canSeeOrders,
    },
    {
      key: 'stock',
      icon: <ShopIcon path={SI.shop} />,
      label: t('pages.adminDashboard.commercialReadiness.stock'),
      value: lowStockProducts,
      target: '/admin/inventory?level=low',
      tone: lowStockProducts > 0 ? 'watch' : 'ready',
      canNavigate: canSeeInventory,
    },
    {
      key: 'afterSales',
      icon: <WarningOutlined />,
      label: t('pages.adminDashboard.commercialReadiness.afterSales'),
      value: returnRequestedOrders + returnApprovedOrders + returnShippedOrders + refundingPayments,
      target: '/admin/orders?quick=AFTER_SALES',
      tone: returnRequestedOrders + returnApprovedOrders + returnShippedOrders + refundingPayments > 0 ? 'risk' : 'ready',
      canNavigate: canSeeOrders,
    },
  ];
  const dashboardProductName = (item: { id?: number; productId?: number; name?: string; productName?: string }) => (
    (item.productName || item.name || '').trim() || t('pages.profile.productFallback', { id: item.productId || item.id || '-' })
  );
  const topProductColumns = [
    {
      title: t('common.image'),
      dataIndex: 'imageUrl',
      key: 'imageUrl',
      width: 72,
      render: (value: string, row: TopDashboardProduct) => {
        const productName = dashboardProductName(row);
        return <ShopAvatar shape="square" size={48} src={resolveProductImage(value)}>{productName.slice(0, 1)}</ShopAvatar>;
      },
    },
    {
      title: t('pages.productAdmin.productName'),
      dataIndex: 'productName',
      key: 'productName',
      render: (_value: string, row: TopDashboardProduct) => dashboardProductName(row),
    },
    { title: t('common.quantity'), dataIndex: 'quantity', key: 'quantity', width: 110 },
    {
      title: t('pages.adminDashboard.revenue'),
      dataIndex: 'revenue',
      key: 'revenue',
      width: 140,
      render: (value: number) => <span className="commerce-money commerce-money--emphasis">{formatMoney(value)}</span>,
    },
  ];

  const periodComparison = stats.periodComparison;
  const periodDelta = periodComparison?.deltaPercent;
  const categoryRevenueBreakdown = stats.categoryRevenueBreakdown || [];
  const brandRevenueBreakdown = stats.brandRevenueBreakdown || [];
  const repeatBuyerStats = stats.repeatBuyerStats;
  const orderFunnel = stats.orderFunnel;
  const couponRoi = stats.couponRoi || [];
  const topStockAlertDemand = stats.topStockAlertDemand || [];
  const abandonedCartInsights = abandonedCartOverride ?? stats.abandonedCartInsights;
  const abandonedStaleHours = Number(abandonedCartInsights?.staleHours || abandonedWindowHours || 24);
  const abandonedCartCount = Number(abandonedCartInsights?.abandonedCartCount || 0);
  const abandonedItemCount = Number(abandonedCartInsights?.abandonedItemCount || 0);
  const abandonedValue = Number(abandonedCartInsights?.abandonedValue || 0);
  const abandonedTopProducts: AbandonedCartProductItem[] = abandonedCartInsights && Array.isArray(abandonedCartInsights.topProducts)
    ? abandonedCartInsights.topProducts
    : [];
  const maxCategoryRevenue = categoryRevenueBreakdown.reduce((max, item) => Math.max(max, Number(item.revenue || 0)), 1);
  const maxBrandRevenue = brandRevenueBreakdown.reduce((max, item) => Math.max(max, Number(item.revenue || 0)), 1);
  const activeRangeTitle = appliedCustomRange
    ? `${appliedCustomRange.startDate} ~ ${appliedCustomRange.endDate}`
    : (stats.dateRange?.startDate && stats.dateRange?.endDate && stats.dateRange.days !== trendDays
      ? `${stats.dateRange.startDate} ~ ${stats.dateRange.endDate}`
      : t('pages.adminDashboard.rangeDaysLabel', { days: trendDays }));

  const effectivePaidOrders = periodComparison ? Number(periodComparison.current.paidOrders || 0) : Number(stats.paidOrders || 0);
  const effectiveAverageOrderValue = periodComparison ? Number(periodComparison.current.averageOrderValue || 0) : Number(stats.averageOrderValue || 0);
  const effectiveNetRevenue = periodComparison ? Number(periodComparison.current.netRevenue || 0) : netRevenue;
  const effectiveRefundedAmount = periodComparison ? Number(periodComparison.current.refundedAmount || 0) : refundedAmount;

  const handleAbandonedWindowSelect = async (hours: number) => {
    abandonedWindowHoursRef.current = hours;
    setAbandonedWindowHours(hours);
    await fetchAbandonedCarts(hours);
  };

  const handleRemindAbandonedCarts = async (dryRun: boolean) => {
    if (!mountedRef.current || abandonedRemindLockRef.current) return;
    if (!canRemindAbandonedCarts) {
      message.error(t('adminLayout.noPermission'));
      return;
    }
    if (typeof adminApi.remindAbandonedCarts !== 'function') return;
    abandonedRemindLockRef.current = true;
    setAbandonedRemindLoading(dryRun ? 'dryRun' : 'send');
    try {
      const res = await adminApi.remindAbandonedCarts({
        staleHours: abandonedStaleHours,
        limit: 20,
        dryRun,
      });
      if (!mountedRef.current) return;
      const payload = res.data;
      if (dryRun) {
        message.info(t('pages.adminDashboard.abandonedRemindDryRunResult', {
          eligible: Number(payload?.eligibleCount || 0),
          candidates: Number(payload?.candidates || 0),
          skipped: Number(payload?.skippedCooldown || 0),
        }));
      } else {
        setAbandonedRemindConfirmOpen(false);
        message.success(t('pages.adminDashboard.abandonedRemindSuccess', {
          sent: Number(payload?.sent || 0),
          skipped: Number(payload?.skippedCooldown || 0),
          failed: Number(payload?.failed || 0),
        }));
      }
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      message.error(getApiErrorMessage(error, t('pages.adminDashboard.abandonedRemindFailed'), language));
    } finally {
      abandonedRemindLockRef.current = false;
      if (mountedRef.current) {
        setAbandonedRemindLoading(null);
      }
    }
  };

  const handleExportCsv = () => {
    const kpiRows: Array<[string, string | number]> = [
      [t('pages.adminDashboard.rangeLabel'), activeRangeTitle],
      [t('pages.adminDashboard.products'), Number(stats.totalProducts || 0)],
      [t('pages.adminDashboard.orders'), Number(stats.totalOrders || 0)],
      [t('pages.adminDashboard.users'), Number(stats.totalUsers || 0)],
      [t('pages.adminDashboard.revenue'), Number(stats.totalRevenue || 0).toFixed(2)],
      [t('pages.adminDashboard.netRevenue'), effectiveNetRevenue.toFixed(2)],
      [t('pages.adminDashboard.paidOrders'), effectivePaidOrders],
      [t('pages.adminDashboard.pendingPayment'), pendingPaymentOrders],
      [t('pages.adminDashboard.lowStock'), lowStockProducts],
      [t('pages.adminDashboard.conversionRate'), `${Number(stats.conversionRate || 0).toFixed(2)}%`],
      [t('pages.adminDashboard.averageOrderValue'), effectiveAverageOrderValue.toFixed(2)],
      [t('pages.adminDashboard.refundedOrders'), refundedOrders],
      [t('pages.adminDashboard.refundedAmount'), effectiveRefundedAmount.toFixed(2)],
      [t('pages.adminDashboard.refundRate'), `${refundRate.toFixed(2)}%`],
      [t('pages.adminDashboard.trackingCoverage'), `${trackingCoverage}%`],
    ];
    const csvLines: string[] = [
      [t('pages.adminDashboard.exportMetric'), t('pages.adminDashboard.exportValue')].map(escapeDashboardCsvCell).join(','),
      ...kpiRows.map(([metric, value]) => [metric, value].map(escapeDashboardCsvCell).join(',')),
      '',
      [t('pages.adminDashboard.exportDate'), t('pages.adminDashboard.orders'), t('pages.adminDashboard.revenue')].map(escapeDashboardCsvCell).join(','),
      ...salesTrendData.map((row) => [
        row.date,
        Number(row.orders || 0),
        Number(row.revenue || 0).toFixed(2),
      ].map(escapeDashboardCsvCell).join(',')),
      '',
      [t('pages.adminDashboard.categoryRevenueTitle'), t('pages.adminDashboard.orders'), t('common.quantity'), t('pages.adminDashboard.revenue')].map(escapeDashboardCsvCell).join(','),
      ...categoryRevenueBreakdown.map((item) => [
        item.categoryName,
        Number(item.orders || 0),
        Number(item.quantity || 0),
        Number(item.revenue || 0).toFixed(2),
      ].map(escapeDashboardCsvCell).join(',')),
      '',
      [t('pages.adminDashboard.brandRevenueTitle'), t('pages.adminDashboard.orders'), t('common.quantity'), t('pages.adminDashboard.revenue')].map(escapeDashboardCsvCell).join(','),
      ...brandRevenueBreakdown.map((item) => [
        item.brand,
        Number(item.orders || 0),
        Number(item.quantity || 0),
        Number(item.revenue || 0).toFixed(2),
      ].map(escapeDashboardCsvCell).join(',')),
      '',
      [t('pages.adminDashboard.repeatBuyersTitle'), t('pages.adminDashboard.exportValue')].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.uniqueBuyers'), Number(repeatBuyerStats?.uniqueBuyers || 0)].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.repeatBuyersTitle'), Number(repeatBuyerStats?.repeatBuyers || 0)].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.repeatBuyerRate'), `${Number(repeatBuyerStats?.repeatBuyerRate || 0).toFixed(1)}%`].map(escapeDashboardCsvCell).join(','),
      '',
      [t('pages.adminDashboard.funnelTitle'), t('pages.adminDashboard.exportValue')].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.funnelCreated'), Number(orderFunnel?.created || 0)].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.funnelPaid'), Number(orderFunnel?.paid || 0)].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.funnelShipped'), Number(orderFunnel?.shipped || 0)].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.funnelCompleted'), Number(orderFunnel?.completed || 0)].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.funnelCancelled'), Number(orderFunnel?.cancelled || 0)].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.funnelRefunded'), Number(orderFunnel?.refunded || 0)].map(escapeDashboardCsvCell).join(','),
      ...(orderFunnel && orderFunnel.avgHoursToShip != null && Number.isFinite(Number(orderFunnel.avgHoursToShip))
        ? [[t('pages.adminDashboard.funnelAvgHoursToShip', { hours: Number(orderFunnel.avgHoursToShip).toFixed(1) }), Number(orderFunnel.avgHoursToShip).toFixed(1)].map(escapeDashboardCsvCell).join(',')]
        : []),
      '',
      [
        t('pages.adminDashboard.couponRoiTitle'),
        t('pages.adminDashboard.couponRoiClaimed'),
        t('pages.adminDashboard.couponRoiRedeemed'),
        t('pages.adminDashboard.couponRoiRate'),
        t('pages.adminDashboard.couponRoiRevenue'),
        t('pages.adminDashboard.couponRoiDiscount'),
        t('pages.adminDashboard.couponRoiNet'),
      ].map(escapeDashboardCsvCell).join(','),
      ...couponRoi.map((item) => [
        item.code ? `${item.name} (${item.code})` : item.name,
        Number(item.claimed || 0),
        Number(item.redeemed || 0),
        `${Number(item.redemptionRate || 0).toFixed(1)}%`,
        Number(item.attributedRevenue || 0).toFixed(2),
        Number(item.discountCost || 0).toFixed(2),
        Number(item.netRevenue || 0).toFixed(2),
      ].map(escapeDashboardCsvCell).join(',')),
      '',
      [
        t('pages.adminDashboard.stockAlertDemandTitle'),
        t('pages.adminDashboard.stockAlertDemandStock'),
        t('pages.adminDashboard.stockAlertDemandActive'),
      ].map(escapeDashboardCsvCell).join(','),
      ...topStockAlertDemand.map((item) => [
        item.productName || `#${item.productId}`,
        Number(item.stock || 0),
        Number(item.activeAlerts || 0),
      ].map(escapeDashboardCsvCell).join(',')),
      '',
      [t('pages.adminDashboard.abandonedCartsTitle', { hours: abandonedStaleHours }), t('pages.adminDashboard.exportValue')].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.abandonedCartsCount'), abandonedCartCount].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.abandonedCartsItems'), abandonedItemCount].map(escapeDashboardCsvCell).join(','),
      [t('pages.adminDashboard.abandonedCartsValue'), abandonedValue.toFixed(2)].map(escapeDashboardCsvCell).join(','),
      [
        t('pages.adminDashboard.stockAlertDemandProduct'),
        t('pages.adminDashboard.stockAlertDemandStock'),
        t('pages.adminDashboard.abandonedCartsUsers'),
        t('pages.adminDashboard.abandonedCartsQty'),
        t('pages.adminDashboard.abandonedCartsPotential'),
      ].map(escapeDashboardCsvCell).join(','),
      ...abandonedTopProducts.map((item) => [
        item.productName || `#${item.productId}`,
        Number(item.stock || 0),
        Number(item.cartUsers || 0),
        Number(item.totalQuantity || 0),
        Number(item.potentialRevenue || 0).toFixed(2),
      ].map(escapeDashboardCsvCell).join(',')),
    ];
    const csvContent = `\uFEFF${csvLines.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const dateStamp = new Date().toISOString().slice(0, 10);
    const rangeFilenamePart = appliedCustomRange
      ? `${appliedCustomRange.startDate}_to_${appliedCustomRange.endDate}`
      : `${trendDays}d`;
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      downloadBlob(blob, `shopmx-dashboard-${rangeFilenamePart}-${dateStamp}.csv`);
    }
    message.success(t('pages.adminDashboard.exportSuccess'));
  };

  const handleExportReturnsCsv = async () => {
    if (exportingReturnsCsv || typeof adminApi?.exportAnalyticsCsv !== 'function') return;
    setExportingReturnsCsv(true);
    try {
      const response = await adminApi.exportAnalyticsCsv({
        report: 'returns',
        ...(appliedCustomRange
          ? { startDate: appliedCustomRange.startDate, endDate: appliedCustomRange.endDate }
          : { days: trendDays }),
      });
      const dateStamp = new Date().toISOString().slice(0, 10);
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        downloadBlob(response.data, `shopmx-returns-analytics-${dateStamp}.csv`);
      }
      message.success(t('pages.adminDashboard.exportSuccess'));
    } catch (error: unknown) {
      message.error(getApiErrorMessage(error, t('messages.operationFailed'), language));
    } finally {
      setExportingReturnsCsv(false);
    }
  };
  const renderScopeBadge = (scope: 'period' | 'allTime') => (
    <span className={`admin-dashboard__scopeBadge admin-dashboard__scopeBadge--${scope}`}>
      {scope === 'period' ? t('pages.adminDashboard.periodScopedBadge') : t('pages.adminDashboard.allTimeBadge')}
    </span>
  );
  const renderDeltaBadge = (delta?: number | null, invertGood = false) => {
    if (typeof delta !== 'number' || !Number.isFinite(delta)) return null;
    const isPositive = delta > 0;
    const isZero = delta === 0;
    const isGood = isZero ? true : (invertGood ? !isPositive : isPositive);
    const toneClass = isZero ? 'neutral' : (isGood ? 'positive' : 'negative');
    const formatted = `${isPositive ? '+' : ''}${delta.toFixed(1)}%`;
    return (
      <span className={`admin-dashboard__deltaBadge admin-dashboard__deltaBadge--${toneClass}`}>
        <strong>{formatted}</strong> {t('pages.adminDashboard.vsPreviousPeriod')}
      </span>
    );
  };
  const handleApplyCustomRange = () => {
    if (!draftStartDate || !draftEndDate) return;
    const [startDate, endDate] = draftStartDate > draftEndDate
      ? [draftEndDate, draftStartDate]
      : [draftStartDate, draftEndDate];
    if (getInclusiveRangeDays(startDate, endDate) > MAX_CUSTOM_RANGE_DAYS) {
      message.warning(t('pages.adminDashboard.rangeMaxDaysError', { max: MAX_CUSTOM_RANGE_DAYS }));
      return;
    }
    setAppliedCustomRange({ startDate, endDate });
  };
  const opsAfterSalesTotal = returnRequestedOrders + returnApprovedOrders + returnShippedOrders + refundingPayments;
  const opsTabKeys: Array<'actions' | 'returns' | 'sla'> = ['actions', 'returns', 'sla'];
  const handleOpsTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    handleRovingTablistKeyDown(event, {
      tabKeys: opsTabKeys,
      activeKey: activeOpsTab,
      onActivate: (nextKey) => setActiveOpsTab(nextKey as 'actions' | 'returns' | 'sla'),
      getTabElementId: (key) => `admin-dashboard-ops-tab-${key}`,
    });
  };
  const funnelMaxCount = Math.max(
    1,
    Number(orderFunnel?.created || 0),
    Number(orderFunnel?.paid || 0),
    Number(orderFunnel?.shipped || 0),
    Number(orderFunnel?.completed || 0),
    Number(orderFunnel?.cancelled || 0),
    Number(orderFunnel?.refunded || 0),
  );
  const funnelSteps = orderFunnel ? [
    { key: 'created', label: t('pages.adminDashboard.funnelCreated'), count: Number(orderFunnel.created || 0), color: '#124734' },
    { key: 'paid', label: t('pages.adminDashboard.funnelPaid'), count: Number(orderFunnel.paid || 0), color: '#1d6f42' },
    { key: 'shipped', label: t('pages.adminDashboard.funnelShipped'), count: Number(orderFunnel.shipped || 0), color: '#2b7a5c' },
    { key: 'completed', label: t('pages.adminDashboard.funnelCompleted'), count: Number(orderFunnel.completed || 0), color: '#52c41a' },
    { key: 'cancelled', label: t('pages.adminDashboard.funnelCancelled'), count: Number(orderFunnel.cancelled || 0), color: '#d46b08' },
    { key: 'refunded', label: t('pages.adminDashboard.funnelRefunded'), count: Number(orderFunnel.refunded || 0), color: '#cf1322' },
  ] : [];
  const hasFunnelData = funnelSteps.some((step) => step.count > 0);
  const couponRoiColumns = [
    {
      title: t('pages.adminDashboard.couponRoiCoupon'),
      dataIndex: 'name',
      key: 'name',
      render: (_value: string, record: DashboardCouponRoiItem) => (
        <div className="admin-dashboard__couponCell">
          <span>{record.name}</span>
          {record.code ? <ShopTag color="blue">{record.code}</ShopTag> : null}
        </div>
      ),
    },
    { title: t('pages.adminDashboard.couponRoiClaimed'), dataIndex: 'claimed', key: 'claimed', width: 84 },
    { title: t('pages.adminDashboard.couponRoiRedeemed'), dataIndex: 'redeemed', key: 'redeemed', width: 92 },
    {
      title: t('pages.adminDashboard.couponRoiRate'),
      dataIndex: 'redemptionRate',
      key: 'redemptionRate',
      width: 112,
      render: (value: number) => `${Number(value || 0).toFixed(1)}%`,
    },
    {
      title: t('pages.adminDashboard.couponRoiRevenue'),
      dataIndex: 'attributedRevenue',
      key: 'attributedRevenue',
      width: 120,
      render: (value: number) => <span className="commerce-money">{formatMoney(Number(value || 0))}</span>,
    },
    {
      title: t('pages.adminDashboard.couponRoiDiscount'),
      dataIndex: 'discountCost',
      key: 'discountCost',
      width: 116,
      render: (value: number) => <span className="commerce-money">{formatMoney(Number(value || 0))}</span>,
    },
    {
      title: t('pages.adminDashboard.couponRoiNet'),
      dataIndex: 'netRevenue',
      key: 'netRevenue',
      width: 120,
      render: (value: number) => <strong className="commerce-money">{formatMoney(Number(value || 0))}</strong>,
    },
  ];
  const stockAlertDemandColumns = [
    {
      title: t('pages.adminDashboard.stockAlertDemandProduct'),
      dataIndex: 'productName',
      key: 'productName',
      ellipsis: true,
      render: (value: string, record: DashboardStockAlertDemandItem) => value || `#${record.productId}`,
    },
    {
      title: t('pages.adminDashboard.stockAlertDemandStock'),
      dataIndex: 'stock',
      key: 'stock',
      width: 90,
      render: (value: number) => <ShopTag color={Number(value || 0) <= 0 ? 'red' : 'orange'}>{Number(value || 0)}</ShopTag>,
    },
    {
      title: t('pages.adminDashboard.stockAlertDemandActive'),
      dataIndex: 'activeAlerts',
      key: 'activeAlerts',
      width: 110,
      render: (value: number) => <ShopTag color="blue">{Number(value || 0)}</ShopTag>,
    },
    ...(canSeeInventory ? [{
      title: t('common.actions'),
      key: 'restockAction',
      width: 112,
      render: (_value: unknown, record: DashboardStockAlertDemandItem) => {
        const keyword = record.productName || String(record.productId);
        return (
          <ShopButton
            size="small"
            type="link"
            className="admin-dashboard__panelAction"
            aria-label={`${t('pages.adminDashboard.restockAction')}: ${keyword}`}
            onClick={() => navigate(`/admin/inventory?keyword=${encodeURIComponent(keyword)}`)}
          >
            {t('pages.adminDashboard.restockAction')}
          </ShopButton>
        );
      },
    }] : []),
  ];
  const abandonedCartColumns = [
    {
      title: t('pages.adminDashboard.stockAlertDemandProduct'),
      dataIndex: 'productName',
      key: 'productName',
      ellipsis: true,
      render: (value: string, record: AbandonedCartProductItem) => value || `#${record.productId}`,
    },
    {
      title: t('pages.adminDashboard.stockAlertDemandStock'),
      dataIndex: 'stock',
      key: 'stock',
      width: 90,
      render: (value: number) => (
        <ShopTag color={Number(value || 0) <= 0 ? 'red' : Number(value || 0) <= 5 ? 'orange' : 'green'}>
          {Number(value || 0)}
        </ShopTag>
      ),
    },
    {
      title: t('pages.adminDashboard.abandonedCartsUsers'),
      dataIndex: 'cartUsers',
      key: 'cartUsers',
      width: 100,
      render: (value: number) => Number(value || 0),
    },
    {
      title: t('pages.adminDashboard.abandonedCartsQty'),
      dataIndex: 'totalQuantity',
      key: 'totalQuantity',
      width: 100,
      render: (value: number) => Number(value || 0),
    },
    {
      title: t('pages.adminDashboard.abandonedCartsPotential'),
      dataIndex: 'potentialRevenue',
      key: 'potentialRevenue',
      width: 140,
      render: (value: number) => <strong className="commerce-money">{formatMoney(Number(value || 0))}</strong>,
    },
    ...(canSeeInventory ? [{
      title: t('common.actions'),
      key: 'inventoryDrilldown',
      width: 112,
      render: (_value: unknown, record: AbandonedCartProductItem) => {
        const keyword = record.sku || record.productName || String(record.productId);
        return (
          <ShopButton
            size="small"
            type="link"
            className="admin-dashboard__panelAction"
            onClick={() => navigate(`/admin/inventory?keyword=${encodeURIComponent(keyword)}`)}
          >
            {t('pages.adminDashboard.abandonedViewInventory')}
          </ShopButton>
        );
      },
    }] : []),
  ];

  return (
    <div className={`admin-dashboard admin-dashboard--${language}`}>
      <div className="admin-dashboard__hero">
        <div className="admin-dashboard__heroIntro">
          <div className="admin-dashboard__heroHeading">
            <ShopTypography.Text className="admin-dashboard__eyebrow">{t('adminLayout.dashboard')}</ShopTypography.Text>
            <Title level={3}>{t('pages.adminDashboard.title')}</Title>
          </div>
          <div className="admin-dashboard__heroControls">
            <div
              className="admin-dashboard__rangeSwitch"
              role="group"
              aria-label={t('pages.adminDashboard.rangeLabel')}
            >
              {DASHBOARD_TREND_RANGES.map((daysOption) => {
                const isActive = !appliedCustomRange && trendDays === daysOption;
                return (
                  <button
                    key={daysOption}
                    type="button"
                    className={`admin-dashboard__rangeButton${isActive ? ' admin-dashboard__rangeButton--active' : ''}`}
                    aria-pressed={isActive}
                    disabled={rangeLoading && isActive}
                    onClick={() => {
                      setAppliedCustomRange(null);
                      setCustomRangeOpen(false);
                      setTrendDays(daysOption);
                    }}
                  >
                    {t(`pages.adminDashboard.range${daysOption}d`, { defaultValue: `${daysOption}d` })}
                  </button>
                );
              })}
              <button
                type="button"
                className={`admin-dashboard__rangeButton${customRangeOpen || appliedCustomRange ? ' admin-dashboard__rangeButton--active' : ''}`}
                aria-pressed={Boolean(customRangeOpen || appliedCustomRange)}
                onClick={() => setCustomRangeOpen((prev) => !prev)}
              >
                {t('pages.adminDashboard.customRange')}
              </button>
            </div>
            <ShopButton
              size="small"
              icon={<DownloadOutlined />}
              className="admin-dashboard__exportButton"
              onClick={handleExportCsv}
            >
              {t('pages.adminDashboard.exportFullBiCsv')}
            </ShopButton>
          </div>
          {customRangeOpen ? (
            <div className="admin-dashboard__customRangeBar" data-testid="admin-dashboard-custom-range">
              <input
                type="date"
                className="admin-dashboard__dateInput"
                value={draftStartDate}
                onChange={(event) => setDraftStartDate(event.target.value)}
                aria-label={`${t('pages.adminDashboard.customRange')} - ${t('common.start', { defaultValue: 'Start' })}`}
              />
              <span className="admin-dashboard__dateSeparator">–</span>
              <input
                type="date"
                className="admin-dashboard__dateInput"
                value={draftEndDate}
                onChange={(event) => setDraftEndDate(event.target.value)}
                aria-label={`${t('pages.adminDashboard.customRange')} - ${t('common.end', { defaultValue: 'End' })}`}
              />
              <ShopButton
                size="small"
                type="primary"
                disabled={!draftStartDate || !draftEndDate || rangeLoading}
                onClick={handleApplyCustomRange}
              >
                {t('common.confirm', { defaultValue: 'Apply' })}
              </ShopButton>
            </div>
          ) : null}
        </div>
        <div className="admin-dashboard__heroMeta">
          <span>
            <strong>{openActionCount}</strong>
            <small>{t('pages.adminDashboard.actionCenterTitle')}</small>
          </span>
          <span>
            <strong>{trackingCoverage}%</strong>
            <small>{t('pages.adminDashboard.trackingCoverage')}</small>
          </span>
        </div>
      </div>

      {loadError ? (
        <ShopAlert
          type="warning"
          showIcon
          className="admin-dashboard__staleAlert"
          data-testid="admin-dashboard-stale-warning"
          message={t('pages.adminDashboard.staleDataWarning')}
          description={loadError}
          action={(
            <ShopButton
              size="small"
              type="primary"
              loading={rangeLoading}
              onClick={() => setReloadTick((tick) => tick + 1)}
            >
              {t('common.refresh')}
            </ShopButton>
          )}
        />
      ) : null}

      <Row gutter={[14, 14]} className="admin-dashboard__statRow admin-dashboard__statRow--primary">
        <Col xs={24} sm={12} lg={6}>
          <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--money">
            {renderScopeBadge('allTime')}
            <ShopStatistic title={t('pages.adminDashboard.revenue')} value={Number(stats.totalRevenue || 0)} prefix={<ShopIcon path={SI.wallet} />} formatter={(value) => formatMoney(Number(value || 0))} />
          </ShopCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--orders">
            {renderScopeBadge('allTime')}
            <ShopStatistic title={t('pages.adminDashboard.orders')} value={stats.totalOrders} prefix={<ShoppingOutlined />} />
          </ShopCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--catalog">
            {renderScopeBadge('allTime')}
            <ShopStatistic title={t('pages.adminDashboard.products')} value={stats.totalProducts} prefix={<ShopIcon path={SI.shop} />} />
          </ShopCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--users">
            {renderScopeBadge('allTime')}
            <ShopStatistic title={t('pages.adminDashboard.users')} value={stats.totalUsers} prefix={<TeamOutlined />} />
          </ShopCard>
        </Col>
      </Row>

      {canSeeLoyalty && loyaltySummary ? (
        <ShopCard
          className="admin-dashboard__loyaltyTile"
          data-testid="admin-dashboard-loyalty-tile"
        >
          <div className="admin-dashboard__loyaltyTileInner">
            <div className="admin-dashboard__loyaltyTileInfo">
              <span className="admin-dashboard__loyaltyTileIcon" aria-hidden="true">
                <GiftOutlined />
              </span>
              <div className="admin-dashboard__loyaltyTileText">
                <ShopTypography.Text strong className="admin-dashboard__loyaltyTileTitle">
                  {t('pages.adminDashboard.loyaltyTileTitle')}
                </ShopTypography.Text>
                <ShopSpace wrap size={[12, 4]} className="admin-dashboard__loyaltyTileMetrics">
                  <ShopTag color="green">
                    {t('pages.adminDashboard.loyaltyTileAccounts', { count: Number(loyaltySummary.totalAccounts || 0) })}
                  </ShopTag>
                  <ShopTag color="gold">
                    {t('pages.adminDashboard.loyaltyTileActivePoints', { points: Number(loyaltySummary.activePointsTotal || 0) })}
                  </ShopTag>
                </ShopSpace>
              </div>
            </div>
            {canSeeLoyaltyPage || canSeeUsers ? (
              <ShopButton
                size="small"
                type="primary"
                onClick={() => navigate(canSeeLoyaltyPage ? '/admin/loyalty' : '/admin/users')}
              >
                {t('pages.adminDashboard.loyaltyTileManage')}
              </ShopButton>
            ) : null}
          </div>
        </ShopCard>
      ) : null}

      <Row gutter={[14, 14]} className="admin-dashboard__contentRow admin-dashboard__analyticsRow">
        <Col xs={24} lg={16}>
          <ShopCard
            className={`admin-dashboard__panel admin-dashboard__trendPanel${rangeLoading ? ' admin-dashboard__trendPanel--loading' : ''}`}
            title={activeRangeTitle}
            extra={renderScopeBadge('period')}
          >
            {deferredPanelsReady ? (
              <div className="admin-dashboard__trendPanelBody" aria-busy={rangeLoading}>
                <TrendChart
                  data={salesTrendData}
                  formatMoney={formatMoney}
                  labels={trendChartLabels}
                />
              </div>
            ) : (
              <div className="admin-dashboard__deferredPanelPlaceholder admin-dashboard__deferredPanelPlaceholder--trend" aria-hidden="true" />
            )}
          </ShopCard>
        </Col>
        <Col xs={24} lg={8}>
          <ShopCard className="admin-dashboard__panel" title={t('pages.adminDashboard.orderStatus')} extra={renderScopeBadge('allTime')}>
            <DonutChart
              data={statusChartData}
              labels={donutChartLabels}
            />
          </ShopCard>
        </Col>
      </Row>

      <Row gutter={[14, 14]} className="admin-dashboard__statRow">
        <Col xs={24} sm={12} lg={6}>
          <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--success">
            {renderScopeBadge(periodComparison ? 'period' : 'allTime')}
            <ShopStatistic title={t('pages.adminDashboard.paidOrders')} value={periodComparison ? periodComparison.current.paidOrders : (stats.paidOrders || 0)} prefix={<CheckCircleOutlined />} />
            {renderDeltaBadge(periodDelta?.paidOrders)}
          </ShopCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ShopCard className={pendingPaymentOrders > 0 ? 'admin-dashboard__statCard admin-dashboard__statCard--warning' : 'admin-dashboard__statCard admin-dashboard__statCard--calm'}>
            {renderScopeBadge('allTime')}
            <ShopStatistic title={t('pages.adminDashboard.pendingPayment')} value={stats.pendingPaymentOrders || 0} prefix={<ClockCircleOutlined />} />
          </ShopCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ShopCard
            className={[
              'admin-dashboard__statCard',
              lowStockProducts > 0 ? 'admin-dashboard__statCard--danger' : 'admin-dashboard__statCard--calm',
              canSeeInventory ? 'admin-dashboard__statCard--interactive' : '',
            ].filter(Boolean).join(' ')}
          >
            {canSeeInventory ? (
              <button
                type="button"
                className="admin-dashboard__statCardButton"
                aria-label={dashboardDrilldownLabel(t('pages.inventoryAdmin.title'), t('pages.adminDashboard.lowStock'), lowStockProducts)}
                title={dashboardDrilldownLabel(t('pages.inventoryAdmin.title'), t('pages.adminDashboard.lowStock'), lowStockProducts)}
                onClick={() => navigate('/admin/inventory?level=low')}
              >
                {renderScopeBadge('allTime')}
                <ShopStatistic title={t('pages.adminDashboard.lowStock')} value={stats.lowStockProducts || 0} prefix={<WarningOutlined />} />
              </button>
            ) : (
              <>
                {renderScopeBadge('allTime')}
                <ShopStatistic title={t('pages.adminDashboard.lowStock')} value={stats.lowStockProducts || 0} prefix={<WarningOutlined />} />
              </>
            )}
          </ShopCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--growth">
            {renderScopeBadge('allTime')}
            <ShopStatistic title={t('pages.adminDashboard.conversionRate')} value={stats.conversionRate || 0} suffix="%" prefix={<ShopIcon path={SI.rise} />} precision={2} />
          </ShopCard>
        </Col>
      </Row>

      <div className="admin-dashboard__statRow admin-dashboard__kpiGridFive">
        <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--money">
          {renderScopeBadge(periodComparison ? 'period' : 'allTime')}
          <ShopStatistic title={t('pages.adminDashboard.averageOrderValue')} value={periodComparison ? periodComparison.current.averageOrderValue : (stats.averageOrderValue || 0)} prefix={<ShopIcon path={SI.wallet} />} formatter={(value) => formatMoney(Number(value || 0))} precision={2} />
          {renderDeltaBadge(periodDelta?.averageOrderValue)}
        </ShopCard>
        <ShopCard className="admin-dashboard__statCard admin-dashboard__statCard--money">
          {renderScopeBadge(periodComparison ? 'period' : 'allTime')}
          <ShopStatistic title={t('pages.adminDashboard.netRevenue')} value={periodComparison ? periodComparison.current.netRevenue : netRevenue} prefix={<ShopIcon path={SI.wallet} />} formatter={(value) => formatMoney(Number(value || 0))} />
          {renderDeltaBadge(periodDelta?.netRevenue)}
        </ShopCard>
        <ShopCard className={refundedAmount > 0 ? 'admin-dashboard__statCard admin-dashboard__statCard--warning' : 'admin-dashboard__statCard admin-dashboard__statCard--calm'}>
          {renderScopeBadge(periodComparison ? 'period' : 'allTime')}
          <ShopStatistic title={t('pages.adminDashboard.refundedAmount')} value={periodComparison ? periodComparison.current.refundedAmount : refundedAmount} prefix={<ShopIcon path={SI.wallet} />} formatter={(value) => formatMoney(Number(value || 0))} />
          {renderDeltaBadge(periodDelta?.refundedAmount, true)}
        </ShopCard>
        <ShopCard className={refundedOrders > 0 ? 'admin-dashboard__statCard admin-dashboard__statCard--warning' : 'admin-dashboard__statCard admin-dashboard__statCard--calm'}>
          {renderScopeBadge('allTime')}
          <ShopStatistic title={t('pages.adminDashboard.refundedOrders')} value={refundedOrders} prefix={<WarningOutlined />} />
        </ShopCard>
        <ShopCard className={refundRate > 0 ? 'admin-dashboard__statCard admin-dashboard__statCard--warning' : 'admin-dashboard__statCard admin-dashboard__statCard--calm'}>
          {renderScopeBadge('allTime')}
          <ShopStatistic title={t('pages.adminDashboard.refundRate')} value={refundRate} suffix="%" prefix={<ShopIcon path={SI.rise} />} precision={2} />
        </ShopCard>
      </div>

      <Row gutter={[16, 16]} className="admin-dashboard__contentRow admin-dashboard__breakdownRow">
        <Col xs={24} lg={8}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.categoryRevenueTitle')}
            extra={renderScopeBadge('period')}
          >
            <div className="admin-dashboard__breakdownList" data-testid="admin-dashboard-category-breakdown">
              {categoryRevenueBreakdown.length > 0 ? categoryRevenueBreakdown.slice(0, 6).map((item) => (
                <div key={`${item.categoryId ?? item.categoryName}`} className="admin-dashboard__breakdownItem">
                  <div className="admin-dashboard__breakdownItemHeader">
                    <span className="admin-dashboard__breakdownName">{item.categoryName}</span>
                    <strong className="commerce-money">{formatMoney(item.revenue)}</strong>
                  </div>
                  <ShopProgress
                    percent={Math.min(100, Math.round((Number(item.revenue || 0) / maxCategoryRevenue) * 100))}
                    showInfo={false}
                    strokeColor="#124734"
                  />
                  <span className="admin-dashboard__breakdownMeta">
                    {item.orders} {t('pages.adminDashboard.orderUnit')} · {item.quantity} {t('common.quantity')}
                  </span>
                </div>
              )) : (
                <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.noOrderData')}</div>
              )}
            </div>
          </ShopCard>
        </Col>
        <Col xs={24} lg={8}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.brandRevenueTitle')}
            extra={renderScopeBadge('period')}
          >
            <div className="admin-dashboard__breakdownList" data-testid="admin-dashboard-brand-breakdown">
              {brandRevenueBreakdown.length > 0 ? brandRevenueBreakdown.slice(0, 6).map((item) => (
                <div key={item.brand} className="admin-dashboard__breakdownItem">
                  <div className="admin-dashboard__breakdownItemHeader">
                    <span className="admin-dashboard__breakdownName">{item.brand}</span>
                    <strong className="commerce-money">{formatMoney(item.revenue)}</strong>
                  </div>
                  <ShopProgress
                    percent={Math.min(100, Math.round((Number(item.revenue || 0) / maxBrandRevenue) * 100))}
                    showInfo={false}
                    strokeColor="#2b7a5c"
                  />
                  <span className="admin-dashboard__breakdownMeta">
                    {item.orders} {t('pages.adminDashboard.orderUnit')} · {item.quantity} {t('common.quantity')}
                  </span>
                </div>
              )) : (
                <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.noOrderData')}</div>
              )}
            </div>
          </ShopCard>
        </Col>
        <Col xs={24} lg={8}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.repeatBuyersTitle')}
            extra={renderScopeBadge('period')}
          >
            <div className="admin-dashboard__repeatBuyers" data-testid="admin-dashboard-repeat-buyers">
              <ShopStatistic
                title={t('pages.adminDashboard.repeatBuyerRate')}
                value={Number(repeatBuyerStats?.repeatBuyerRate || 0)}
                suffix="%"
                precision={1}
                prefix={<TeamOutlined />}
              />
              <ShopProgress
                percent={Math.min(100, Math.round(Number(repeatBuyerStats?.repeatBuyerRate || 0)))}
                showInfo={false}
                strokeColor="#124734"
              />
              <ShopSpace direction="vertical" className="admin-dashboard__metricList">
                <div>
                  <span>{t('pages.adminDashboard.uniqueBuyers')}</span>
                  <strong>{Number(repeatBuyerStats?.uniqueBuyers || 0)}</strong>
                </div>
                <div>
                  <span>{t('pages.adminDashboard.repeatBuyersTitle')}</span>
                  <strong>{Number(repeatBuyerStats?.repeatBuyers || 0)}</strong>
                </div>
              </ShopSpace>
            </div>
          </ShopCard>
        </Col>
      </Row>

      <Row gutter={[16, 16]} className="admin-dashboard__contentRow admin-dashboard__biRow">
        <Col xs={24} lg={8}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.funnelTitle')}
            extra={renderScopeBadge('period')}
          >
            <div className="admin-dashboard__funnel" data-testid="admin-dashboard-order-funnel">
              <div className="admin-dashboard__funnelHeader">
                <ShopTypography.Text type="secondary">{t('pages.adminDashboard.funnelSubtitle')}</ShopTypography.Text>
                {orderFunnel && orderFunnel.avgHoursToShip != null && Number.isFinite(Number(orderFunnel.avgHoursToShip)) ? (
                  <ShopTag color="green">
                    {t('pages.adminDashboard.funnelAvgHoursToShip', {
                      hours: Number(orderFunnel.avgHoursToShip).toFixed(1),
                    })}
                  </ShopTag>
                ) : null}
              </div>
              {hasFunnelData ? (
                <div className="admin-dashboard__breakdownList">
                  {funnelSteps.map((step) => (
                    <div key={step.key} className="admin-dashboard__breakdownItem">
                      <div className="admin-dashboard__breakdownItemHeader">
                        <span className="admin-dashboard__breakdownName">{step.label}</span>
                        <strong>{step.count}</strong>
                      </div>
                      <ShopProgress
                        percent={Math.min(100, Math.round((step.count / funnelMaxCount) * 100))}
                        showInfo={false}
                        strokeColor={step.color}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.noOrderData')}</div>
              )}
            </div>
          </ShopCard>
        </Col>
        <Col xs={24} lg={10}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.couponRoiTitle')}
            extra={renderScopeBadge('period')}
          >
            <div data-testid="admin-dashboard-coupon-roi">
              {couponRoi.length > 0 ? (
                <Table
                  columns={couponRoiColumns}
                  dataSource={couponRoi}
                  rowKey="couponId"
                  pagination={false}
                  size="small"
                  scroll={{ x: 640 }}
                />
              ) : (
                <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.couponRoiEmpty')}</div>
              )}
            </div>
          </ShopCard>
        </Col>
        <Col xs={24} lg={6}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.stockAlertDemandTitle')}
            extra={renderScopeBadge('allTime')}
          >
            <div data-testid="admin-dashboard-stock-alert-demand">
              {topStockAlertDemand.length > 0 ? (
                <Table
                  columns={stockAlertDemandColumns}
                  dataSource={topStockAlertDemand}
                  rowKey="productId"
                  pagination={false}
                  size="small"
                  scroll={{ x: 320 }}
                />
              ) : (
                <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.stockAlertDemandEmpty')}</div>
              )}
            </div>
          </ShopCard>
        </Col>
      </Row>

      <Row gutter={[16, 16]} className="admin-dashboard__contentRow">
        <Col xs={24}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.returnsAnalyticsTitle')}
            extra={(
              <ShopSpace size="small">
                <ShopButton
                  size="small"
                  icon={<DownloadOutlined />}
                  loading={exportingReturnsCsv}
                  data-testid="admin-dashboard-export-returns-csv"
                  aria-label={t('pages.adminDashboard.exportReturnsCsv')}
                  title={t('pages.adminDashboard.exportReturnsCsv')}
                  onClick={() => { void handleExportReturnsCsv(); }}
                >
                  {t('pages.adminDashboard.exportReturnsCsv')}
                </ShopButton>
                {renderScopeBadge('period')}
              </ShopSpace>
            )}
          >
            <div className="admin-ops-shell" data-testid="admin-dashboard-return-analytics">
              <ShopTypography.Text type="secondary">
                {t('pages.adminDashboard.returnsAnalyticsSubtitle')}
              </ShopTypography.Text>
              {returnAnalytics && (
                returnAnalytics.returnRequestedCount > 0
                || returnAnalytics.completedReturnCount > 0
                || returnAnalytics.topReasons.length > 0
                || returnAnalytics.topReturnedProducts.length > 0
              ) ? (
                <>
                  <div className="admin-ops-stats">
                    <div className="admin-ops-stats__card">
                      <span>{t('pages.adminDashboard.returnRateLabel')}</span>
                      <strong>{`${Number(returnAnalytics.returnRatePct || 0).toFixed(1)}%`}</strong>
                    </div>
                    <div className="admin-ops-stats__card">
                      <span>{t('pages.adminDashboard.avgApproveHours')}</span>
                      <strong>
                        {returnAnalytics.avgHoursToApprove != null && Number.isFinite(Number(returnAnalytics.avgHoursToApprove))
                          ? `${Number(returnAnalytics.avgHoursToApprove).toFixed(1)}h`
                          : '—'}
                      </strong>
                    </div>
                    <div className="admin-ops-stats__card">
                      <span>{t('pages.adminDashboard.avgRefundHours')}</span>
                      <strong>
                        {returnAnalytics.avgHoursToRefund != null && Number.isFinite(Number(returnAnalytics.avgHoursToRefund))
                          ? `${Number(returnAnalytics.avgHoursToRefund).toFixed(1)}h`
                          : '—'}
                      </strong>
                    </div>
                    <div className="admin-ops-stats__card">
                      <span>{t('pages.adminDashboard.refundedAmount')}</span>
                      <strong>{formatMoney(Number(returnAnalytics.totalRefundedAmount || 0))}</strong>
                    </div>
                  </div>

                  <Row gutter={[16, 16]}>
                    <Col xs={24} md={12}>
                      <div className="admin-ops-panel">
                        <div className="admin-ops-panel__header">
                          <span className="admin-ops-panel__title">{t('pages.adminDashboard.topReturnReasons')}</span>
                          {canSeeOrders ? (
                            <ShopButton
                              size="small"
                              onClick={() => navigate('/admin/orders?status=RETURN_REQUESTED')}
                            >
                              {t('pages.adminDashboard.paymentReturnOps.returnAction')}
                            </ShopButton>
                          ) : null}
                        </div>
                        <div className="admin-dashboard__breakdownList" data-testid="admin-dashboard-return-reasons">
                          {returnAnalytics.topReasons.length > 0 ? returnAnalytics.topReasons.map((item) => (
                            <div key={item.reason} className="admin-dashboard__breakdownItem">
                              <div className="admin-dashboard__breakdownItemHeader">
                                {canSeeOrders ? (
                                  <ShopButton
                                    size="small"
                                    type="link"
                                    onClick={() => navigate('/admin/orders?status=RETURN_REQUESTED')}
                                    aria-label={`${item.reason} (${item.count})`}
                                  >
                                    {item.reason}
                                  </ShopButton>
                                ) : (
                                  <span className="admin-dashboard__breakdownName">{item.reason}</span>
                                )}
                                <strong className="commerce-money">{formatMoney(Number(item.refundedAmount || 0))}</strong>
                              </div>
                              <ShopProgress
                                percent={Math.min(100, Math.round(Number(item.sharePct || 0)))}
                                showInfo={false}
                                strokeColor="#d97706"
                              />
                              <span className="admin-dashboard__breakdownMeta">
                                {item.count} {t('pages.adminDashboard.orderUnit')} · {Number(item.sharePct || 0).toFixed(1)}%
                              </span>
                            </div>
                          )) : (
                            <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.returnsAnalyticsEmpty')}</div>
                          )}
                        </div>
                      </div>
                    </Col>
                    <Col xs={24} md={12}>
                      <div className="admin-ops-panel">
                        <div className="admin-ops-panel__header">
                          <span className="admin-ops-panel__title">{t('pages.adminDashboard.topReturnedProducts')}</span>
                        </div>
                        <div className="admin-dashboard__breakdownList" data-testid="admin-dashboard-returned-products">
                          {returnAnalytics.topReturnedProducts.length > 0 ? returnAnalytics.topReturnedProducts.map((item) => {
                            const productLabel = item.productName || `#${item.productId}`;
                            const inspectLabel = `${t('pages.adminDashboard.inspectProductAction')}: ${productLabel}`;
                            return (
                              <div key={item.productId} className="admin-dashboard__breakdownItem">
                                <div className="admin-dashboard__breakdownItemHeader">
                                  <span className="admin-dashboard__breakdownName">{productLabel}</span>
                                  <ShopSpace size="small" wrap>
                                    <strong className="commerce-money">{formatMoney(Number(item.refundedValue || 0))}</strong>
                                    {canSeeProducts ? (
                                      <ShopButton
                                        size="small"
                                        aria-label={inspectLabel}
                                        title={inspectLabel}
                                        onClick={() => navigate(`/admin/products?keyword=${encodeURIComponent(productLabel)}`)}
                                      >
                                        {t('pages.adminDashboard.inspectProductAction')}
                                      </ShopButton>
                                    ) : null}
                                  </ShopSpace>
                                </div>
                                <ShopProgress
                                  percent={Math.min(100, Math.round(Number(item.returnRatePct || 0)))}
                                  showInfo={false}
                                  strokeColor="#cf1322"
                                />
                                <span className="admin-dashboard__breakdownMeta">
                                  {item.returnedUnits}/{item.soldUnits} · {Number(item.returnRatePct || 0).toFixed(1)}%
                                </span>
                              </div>
                            );
                          }) : (
                            <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.returnsAnalyticsEmpty')}</div>
                          )}
                        </div>
                      </div>
                    </Col>
                  </Row>
                </>
              ) : (
                <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.returnsAnalyticsEmpty')}</div>
              )}
            </div>
          </ShopCard>
        </Col>
      </Row>

      <Row gutter={[16, 16]} className="admin-dashboard__contentRow admin-dashboard__abandonedRow">
        <Col xs={24}>
          <ShopCard
            className="admin-dashboard__panel"
            title={t('pages.adminDashboard.abandonedCartsTitle', { hours: abandonedStaleHours })}
            extra={renderScopeBadge('allTime')}
          >
            <div className="admin-dashboard__abandonedCarts" data-testid="admin-dashboard-abandoned-carts">
              <div className="admin-dashboard__abandonedToolbar">
                <ShopTypography.Text type="secondary">
                  {t('pages.adminDashboard.abandonedCartsSubtitle')}
                </ShopTypography.Text>
                <div className="admin-dashboard__abandonedControls">
                  <div
                    className="admin-dashboard__abandonedWindowGroup"
                    role="group"
                    aria-label={t('pages.adminDashboard.abandonedWindowLabel')}
                  >
                    <span className="admin-dashboard__abandonedWindowLabel">
                      {t('pages.adminDashboard.abandonedWindowLabel')}:
                    </span>
                    {ABANDONED_STALE_WINDOW_PRESETS.map((preset) => {
                      const isActive = abandonedStaleHours === preset.hours;
                      return (
                        <button
                          key={preset.hours}
                          type="button"
                          className={`admin-dashboard__rangeButton${isActive ? ' admin-dashboard__rangeButton--active' : ''}`}
                          aria-pressed={isActive}
                          disabled={abandonedLoading}
                          onClick={() => { void handleAbandonedWindowSelect(preset.hours); }}
                        >
                          {t(preset.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                  {canRemindAbandonedCarts ? (
                    <ShopSpace wrap size={8} className="admin-dashboard__abandonedRemindActions">
                      <ShopButton
                        size="small"
                        disabled={abandonedLoading || abandonedRemindLoading !== null}
                        loading={abandonedRemindLoading === 'dryRun'}
                        onClick={() => { void handleRemindAbandonedCarts(true); }}
                      >
                        {t('pages.adminDashboard.abandonedRemindPreview')}
                      </ShopButton>
                      <ShopButton
                        size="small"
                        type="primary"
                        icon={<MailOutlined />}
                        aria-label={t('pages.adminDashboard.abandonedRemindAction')}
                        title={t('pages.adminDashboard.abandonedRemindAction')}
                        disabled={abandonedLoading || abandonedRemindLoading !== null}
                        loading={abandonedRemindLoading === 'send'}
                        onClick={() => setAbandonedRemindConfirmOpen(true)}
                      >
                        {t('pages.adminDashboard.abandonedRemindAction')}
                      </ShopButton>
                    </ShopSpace>
                  ) : null}
                </div>
              </div>
              <div className="admin-dashboard__abandonedKpis" aria-busy={abandonedLoading}>
                <div className="admin-dashboard__abandonedKpiCard">
                  <span className="admin-dashboard__abandonedKpiLabel">{t('pages.adminDashboard.abandonedCartsCount')}</span>
                  <strong className="admin-dashboard__abandonedKpiValue">{abandonedCartCount}</strong>
                </div>
                <div className="admin-dashboard__abandonedKpiCard">
                  <span className="admin-dashboard__abandonedKpiLabel">{t('pages.adminDashboard.abandonedCartsItems')}</span>
                  <strong className="admin-dashboard__abandonedKpiValue">{abandonedItemCount}</strong>
                </div>
                <div className="admin-dashboard__abandonedKpiCard">
                  <span className="admin-dashboard__abandonedKpiLabel">{t('pages.adminDashboard.abandonedCartsValue')}</span>
                  <strong className="admin-dashboard__abandonedKpiValue commerce-money commerce-money--emphasis">
                    {formatMoney(abandonedValue)}
                  </strong>
                </div>
              </div>
              {abandonedTopProducts.length > 0 ? (
                <Table
                  columns={abandonedCartColumns}
                  dataSource={abandonedTopProducts}
                  rowKey="productId"
                  loading={abandonedLoading}
                  pagination={false}
                  size="small"
                  scroll={{ x: 640 }}
                />
              ) : (
                <div className="admin-dashboard__emptyState">
                  {t('pages.adminDashboard.abandonedCartsEmpty', { hours: abandonedStaleHours })}
                </div>
              )}
            </div>
          </ShopCard>
        </Col>
      </Row>

      <section className={`admin-dashboard__readiness admin-dashboard__readiness--${commercialReadinessTone}`} aria-label={commercialReadinessTitle}>
        <div className="admin-dashboard__readinessScore">
          <span className="admin-dashboard__readinessEyebrow">{t('pages.adminDashboard.commercialReadiness.eyebrow')}</span>
          <strong>{commercialReadinessScore}</strong>
          <ShopTag
            className="admin-dashboard__readinessBadge"
            color={commercialReadinessTone === 'ready' ? 'green' : commercialReadinessTone === 'watch' ? 'orange' : 'red'}
          >
            {commercialReadinessLabel}
          </ShopTag>
        </div>
        <div className="admin-dashboard__readinessCopy">
          <ShopTypography.Text strong>{t('pages.adminDashboard.commercialReadiness.title')}</ShopTypography.Text>
          <ShopTypography.Text type="secondary">
            {t('pages.adminDashboard.commercialReadiness.subtitle', {
              actions: openActionCount,
              sla: operationsSlaRiskTotal,
            })}
          </ShopTypography.Text>
          <ShopProgress
            percent={commercialReadinessScore}
            showInfo={false}
            strokeColor={commercialReadinessTone === 'ready' ? '#52c41a' : commercialReadinessTone === 'watch' ? '#faad14' : '#ee4d2d'}
            trailColor="rgba(18, 71, 52, 0.08)"
          />
        </div>
        <div className="admin-dashboard__readinessGrid">
          {commercialReadinessItems.map((item) => (
            item.canNavigate ? (
              <button
                key={item.key}
                type="button"
                className={`admin-dashboard__readinessItem admin-dashboard__readinessItem--${item.tone}`}
                aria-label={dashboardDrilldownLabel(commercialReadinessTitle, item.label, item.value)}
                title={dashboardDrilldownLabel(commercialReadinessTitle, item.label, item.value)}
                onClick={() => navigate(item.target)}
              >
                <span className="admin-dashboard__readinessIcon">{item.icon}</span>
                <span>
                  <strong>{item.value}</strong>
                  <small>{item.label}</small>
                </span>
              </button>
            ) : (
              <div
                key={item.key}
                className={`admin-dashboard__readinessItem admin-dashboard__readinessItem--static admin-dashboard__readinessItem--${item.tone}`}
              >
                <span className="admin-dashboard__readinessIcon">{item.icon}</span>
                <span>
                  <strong>{item.value}</strong>
                  <small>{item.label}</small>
                </span>
              </div>
            )
          ))}
        </div>
      </section>

      <section className="admin-dashboard__opsHub" data-testid="admin-dashboard-ops-hub">
        <div className="admin-dashboard__opsTabs" role="tablist" aria-label={actionCenterLabel}>
          <button
            id="admin-dashboard-ops-tab-actions"
            type="button"
            role="tab"
            aria-selected={activeOpsTab === 'actions'}
            aria-controls="admin-dashboard-ops-panel-actions"
            tabIndex={activeOpsTab === 'actions' ? 0 : -1}
            className={`admin-dashboard__opsTab${activeOpsTab === 'actions' ? ' admin-dashboard__opsTab--active' : ''}`}
            onClick={() => setActiveOpsTab('actions')}
            onKeyDown={handleOpsTabKeyDown}
          >
            {t('pages.adminDashboard.actionCenterTitle')} ({openActionCount})
          </button>
          <button
            id="admin-dashboard-ops-tab-returns"
            type="button"
            role="tab"
            aria-selected={activeOpsTab === 'returns'}
            aria-controls="admin-dashboard-ops-panel-returns"
            tabIndex={activeOpsTab === 'returns' ? 0 : -1}
            className={`admin-dashboard__opsTab${activeOpsTab === 'returns' ? ' admin-dashboard__opsTab--active' : ''}`}
            onClick={() => setActiveOpsTab('returns')}
            onKeyDown={handleOpsTabKeyDown}
          >
            {paymentRefundCopy.title} ({opsAfterSalesTotal})
          </button>
          <button
            id="admin-dashboard-ops-tab-sla"
            type="button"
            role="tab"
            aria-selected={activeOpsTab === 'sla'}
            aria-controls="admin-dashboard-ops-panel-sla"
            tabIndex={activeOpsTab === 'sla' ? 0 : -1}
            className={`admin-dashboard__opsTab${activeOpsTab === 'sla' ? ' admin-dashboard__opsTab--active' : ''}`}
            onClick={() => setActiveOpsTab('sla')}
            onKeyDown={handleOpsTabKeyDown}
          >
            {slaCopy.title} ({operationsSlaRiskTotal})
          </button>
        </div>

        {activeOpsTab === 'actions' ? (
          <div
            id="admin-dashboard-ops-panel-actions"
            role="tabpanel"
            aria-labelledby="admin-dashboard-ops-tab-actions"
            tabIndex={0}
            className={`admin-dashboard__actionBar admin-dashboard__actionBar--${openActionCount > 0 ? 'active' : 'calm'}`}
          >
            <div className="admin-dashboard__actionIntro">
              <WarningOutlined />
              <div>
                <ShopTypography.Text strong>{t('pages.adminDashboard.actionCenterTitle')}</ShopTypography.Text>
                <ShopTypography.Text type="secondary">{t('pages.adminDashboard.actionCenterSubtitle')}</ShopTypography.Text>
              </div>
            </div>
            <div className="admin-dashboard__actionGrid">
              {operationalActions.map((item) => (
                item.canNavigate ? (
                  <button
                    key={item.key}
                    type="button"
                    className={`admin-dashboard__actionCard admin-dashboard__actionCard--${item.tone}`}
                    aria-label={dashboardDrilldownLabel(actionCenterLabel, item.title, item.value)}
                    title={dashboardDrilldownLabel(actionCenterLabel, item.title, item.value)}
                    onClick={() => navigate(item.target)}
                  >
                    <strong>{item.value}</strong>
                    <span>{item.title}</span>
                    <ShopTypography.Text type="secondary">{item.text}</ShopTypography.Text>
                  </button>
                ) : (
                  <div
                    key={item.key}
                    className={`admin-dashboard__actionCard admin-dashboard__actionCard--static admin-dashboard__actionCard--${item.tone}`}
                  >
                    <strong>{item.value}</strong>
                    <span>{item.title}</span>
                    <ShopTypography.Text type="secondary">{item.text}</ShopTypography.Text>
                  </div>
                )
              ))}
            </div>
          </div>
        ) : null}

        {activeOpsTab === 'returns' ? (
          <section
            id="admin-dashboard-ops-panel-returns"
            role="tabpanel"
            aria-labelledby="admin-dashboard-ops-tab-returns"
            tabIndex={0}
            className={`admin-dashboard__paymentOps admin-dashboard__paymentOps--${paymentReturnRiskScore === 0 ? 'ready' : paymentReturnRiskScore >= 6 ? 'risk' : 'watch'}`}
          >
            <div className="admin-dashboard__paymentOpsIntro">
              <ShopTypography.Text strong>{paymentRefundCopy.title}</ShopTypography.Text>
              <ShopTypography.Text type="secondary">{paymentRefundCopy.subtitle}</ShopTypography.Text>
              <ShopTag color={paymentReturnRiskScore === 0 ? 'green' : paymentReturnRiskScore >= 6 ? 'red' : 'orange'}>
                {paymentReturnHealth}
              </ShopTag>
            </div>
            <div className="admin-dashboard__paymentOpsGrid">
              {paymentReturnCards.map((item) => (
                canSeeOrders ? (
                  <button
                    key={item.key}
                    type="button"
                    className={`admin-dashboard__paymentOpsCard admin-dashboard__paymentOpsCard--${item.tone}`}
                    aria-label={dashboardDrilldownLabel(paymentRefundCopy.title, item.label, item.value)}
                    title={dashboardDrilldownLabel(paymentRefundCopy.title, item.label, item.value)}
                    onClick={() => navigate(item.target)}
                  >
                    <strong>{item.value}</strong>
                    <span>{item.label}</span>
                  </button>
                ) : (
                  <div
                    key={item.key}
                    className={`admin-dashboard__paymentOpsCard admin-dashboard__paymentOpsCard--static admin-dashboard__paymentOpsCard--${item.tone}`}
                  >
                    <strong>{item.value}</strong>
                    <span>{item.label}</span>
                  </div>
                )
              ))}
            </div>
            <div className="admin-dashboard__paymentOpsActions">
              <div>
                <ShopTypography.Text strong>{paymentRefundCopy.guideTitle}</ShopTypography.Text>
                <ShopTypography.Text type="secondary">{paymentRefundCopy.guideText}</ShopTypography.Text>
              </div>
              <ShopSpace wrap>
                {canSeeOrders ? (
                  <>
                    <ShopButton size="small" aria-label={`${paymentRefundCopy.title}: ${paymentRefundCopy.paymentAction}`} title={`${paymentRefundCopy.title}: ${paymentRefundCopy.paymentAction}`} onClick={() => navigate('/admin/orders?status=PENDING_PAYMENT')}>{paymentRefundCopy.paymentAction}</ShopButton>
                    <ShopButton size="small" type="primary" aria-label={`${paymentRefundCopy.title}: ${paymentRefundCopy.returnAction}`} title={`${paymentRefundCopy.title}: ${paymentRefundCopy.returnAction}`} onClick={() => navigate('/admin/orders?quick=RETURN_SHIPPED')}>{paymentRefundCopy.returnAction}</ShopButton>
                  </>
                ) : null}
                {canSeeAuditLogs ? (
                  <ShopButton size="small" aria-label={`${paymentRefundCopy.title}: ${paymentRefundCopy.auditAction}`} title={`${paymentRefundCopy.title}: ${paymentRefundCopy.auditAction}`} onClick={() => navigate('/admin/audit-logs?view=payment-failures')}>{paymentRefundCopy.auditAction}</ShopButton>
                ) : null}
                {isSuperAdmin ? (
                  <ShopButton size="small" data-admin-payment-provider-readiness="true" aria-label={`${paymentRefundCopy.title}: ${paymentRefundCopy.providerReadinessAction}`} title={`${paymentRefundCopy.title}: ${paymentRefundCopy.providerReadinessAction}`} onClick={() => navigate('/admin/system')}>{paymentRefundCopy.providerReadinessAction}</ShopButton>
                ) : null}
              </ShopSpace>
            </div>
          </section>
        ) : null}

        {activeOpsTab === 'sla' ? (
          <section
            id="admin-dashboard-ops-panel-sla"
            role="tabpanel"
            aria-labelledby="admin-dashboard-ops-tab-sla"
            tabIndex={0}
            className={`admin-dashboard__sla admin-dashboard__sla--${operationsSlaRiskTotal === 0 ? 'ready' : operationsSlaRiskTotal >= 4 ? 'risk' : 'watch'}`}
          >
            <div className="admin-dashboard__slaIntro">
              <ClockCircleOutlined />
              <div>
                <ShopTypography.Text strong>{slaCopy.title}</ShopTypography.Text>
                <ShopTypography.Text type="secondary">{slaCopy.subtitle}</ShopTypography.Text>
              </div>
              <ShopTag color={operationsSlaRiskTotal === 0 ? 'green' : operationsSlaRiskTotal >= 4 ? 'red' : 'orange'}>
                {operationsSlaHealth}
              </ShopTag>
            </div>
            <div className="admin-dashboard__slaGrid">
              {operationsSlaCards.map((item) => (
                canSeeOrders ? (
                  <button
                    key={item.key}
                    type="button"
                    className={`admin-dashboard__slaCard admin-dashboard__slaCard--${item.tone}`}
                    aria-label={dashboardDrilldownLabel(slaCopy.title, item.title, item.value)}
                    title={dashboardDrilldownLabel(slaCopy.title, item.title, item.value)}
                    onClick={() => navigate(item.target)}
                  >
                    <strong>{item.value}</strong>
                    <span>{item.title}</span>
                    <ShopTypography.Text type="secondary">{item.text}</ShopTypography.Text>
                  </button>
                ) : (
                  <div
                    key={item.key}
                    className={`admin-dashboard__slaCard admin-dashboard__slaCard--static admin-dashboard__slaCard--${item.tone}`}
                  >
                    <strong>{item.value}</strong>
                    <span>{item.title}</span>
                    <ShopTypography.Text type="secondary">{item.text}</ShopTypography.Text>
                  </div>
                )
              ))}
            </div>
          </section>
        ) : null}
      </section>

      <Row gutter={[16, 16]} className="admin-dashboard__contentRow">
        <Col xs={24} lg={8}>
          <ShopCard className={trackingCoverage < 80 ? 'admin-dashboard__panel admin-dashboard__panel--watch' : 'admin-dashboard__panel admin-dashboard__panel--ready'} title={t('pages.adminDashboard.logisticsHealth')}>
            <ShopStatistic title={t('pages.adminDashboard.trackingCoverage')} value={trackingCoverage} suffix="%" prefix={<ShopIcon path={SI.truck} />} />
            <ShopProgress percent={trackingCoverage} strokeColor={trackingCoverage < 80 ? '#faad14' : '#52c41a'} />
            <ShopSpace direction="vertical" className="admin-dashboard__metricList">
              <div>
                <span>{t('pages.adminDashboard.shippedOrders')}</span>
                <strong>{shippedOrders}</strong>
              </div>
              <div>
                <span>{t('pages.adminDashboard.withTracking')}</span>
                <strong>{ordersWithTracking}</strong>
              </div>
              <div className={missingTrackingOrders > 0 ? 'admin-dashboard__metricRow--warning' : undefined}>
                <span>{t('pages.adminDashboard.missingTracking')}</span>
                <strong>{stats.ordersWithoutTracking || 0}</strong>
              </div>
            </ShopSpace>
          </ShopCard>
        </Col>
        <Col xs={24} lg={8}>
          <ShopCard className="admin-dashboard__panel" title={t('pages.adminDashboard.paymentMethods')}>
            <ShopSpace direction="vertical" className="admin-dashboard__paymentMethods">
              {Object.entries(stats.paymentMethodBreakdown || {}).map(([method, count]) => (
                <div key={method} className="admin-dashboard__paymentMethod">
                  <div>
                    <span>{paymentMethodLabel(method, t)}</span>
                    <strong>{count}</strong>
                  </div>
                  <ShopProgress percent={Math.round((count / maxPaymentCount) * 100)} showInfo={false} strokeColor="#52c41a" />
                </div>
              ))}
              {Object.keys(stats.paymentMethodBreakdown || {}).length === 0 && (
                <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.noOrderData')}</div>
              )}
            </ShopSpace>
          </ShopCard>
        </Col>
        <Col xs={24} lg={8}>
          <ShopCard className="admin-dashboard__panel admin-dashboard__trackingPanel" title={t('pages.adminDashboard.trackShipment')}>
            {deferredPanelsReady ? (
              <SeventeenTrackWidget height={420} />
            ) : (
              <div className="admin-dashboard__deferredPanelPlaceholder" aria-hidden="true" />
            )}
          </ShopCard>
        </Col>
      </Row>

      <Row gutter={[16, 16]} className="admin-dashboard__contentRow">
        <Col xs={24} lg={16}>
          <ShopCard className="admin-dashboard__panel" title={t('pages.adminDashboard.recentOrders')}>
            <Table
              columns={recentOrderColumns}
              dataSource={stats.recentOrders}
              rowKey="id"
              pagination={false}
              size="small"
              scroll={{ x: 720 }}
            />
          </ShopCard>
        </Col>
        <Col xs={24} lg={8}>
          <ShopCard className="admin-dashboard__panel" title={t('pages.adminDashboard.statusBreakdown')}>
            {Object.entries(stats.orderStatusBreakdown || {}).map(([status, count]) => (
              <div key={status} className="admin-dashboard__statusRow">
                <ShopTag color={getOrderStatusColor(status)}>{formatOrderStatusLabel(status)}</ShopTag>
                <span>{count}</span>
              </div>
            ))}
            {Object.keys(stats.orderStatusBreakdown || {}).length === 0 && (
              <div className="admin-dashboard__emptyState">{t('pages.adminDashboard.noOrderData')}</div>
            )}
          </ShopCard>
        </Col>
      </Row>

      <Row gutter={[16, 16]} className="admin-dashboard__contentRow">
        <Col xs={24} lg={16}>
          <ShopCard className="admin-dashboard__panel" title={t('pages.adminDashboard.topProducts')}>
            <Table
              columns={topProductColumns}
              dataSource={stats.topProducts || []}
              rowKey="productId"
              pagination={false}
              size="small"
              scroll={{ x: 620 }}
            />
          </ShopCard>
        </Col>
        <Col xs={24} lg={8}>
          <ShopCard
            className={lowStockProducts > 0 ? 'admin-dashboard__panel admin-dashboard__panel--watch' : 'admin-dashboard__panel admin-dashboard__panel--ready'}
            title={t('pages.adminDashboard.lowStockList')}
            extra={canSeeInventory ? (
              <ShopButton
                size="small"
                type="link"
                className="admin-dashboard__panelAction"
                onClick={() => navigate('/admin/inventory?level=low')}
              >
                {t('pages.inventoryAdmin.title')}
              </ShopButton>
            ) : undefined}
          >
            <ShopList
              className="admin-dashboard__lowStockList"
              dataSource={stats.lowStockList || []}
              locale={{ emptyText: t('pages.adminDashboard.noLowStock') }}
              renderItem={(item) => {
                const productName = dashboardProductName(item);
                const restockKeyword = item.name || String(item.id);
                return (
                  <ShopList.Item>
                    <ShopList.Item.Meta
                      avatar={<ShopAvatar shape="square" src={resolveProductImage(item.imageUrl)}>{productName.slice(0, 1)}</ShopAvatar>}
                      title={productName}
                      description={`${t('common.id')}: ${item.id}`}
                    />
                    <ShopSpace size="small">
                      <ShopTag color={(item.stock || 0) <= 0 ? 'red' : 'orange'}>{item.stock}</ShopTag>
                      {canSeeInventory ? (
                        <ShopButton
                          size="small"
                          type="link"
                          className="admin-dashboard__panelAction"
                          aria-label={`${t('pages.adminDashboard.restockAction')}: ${productName}`}
                          onClick={() => navigate(`/admin/inventory?keyword=${encodeURIComponent(restockKeyword)}`)}
                        >
                          {t('pages.adminDashboard.restockAction')}
                        </ShopButton>
                      ) : null}
                    </ShopSpace>
                  </ShopList.Item>
                );
              }}
            />
          </ShopCard>
        </Col>
      </Row>

      <ShopConfirm
        open={abandonedRemindConfirmOpen}
        title={t('pages.adminDashboard.abandonedRemindAction')}
        description={t('pages.adminDashboard.abandonedRemindConfirm', { hours: abandonedStaleHours })}
        okText={t('pages.adminDashboard.abandonedRemindAction')}
        cancelText={t('common.cancel')}
        confirmLoading={abandonedRemindLoading === 'send'}
        closeLabel={t('common.close')}
        onOk={() => handleRemindAbandonedCarts(false)}
        onCancel={() => {
          if (abandonedRemindLoading !== 'send') {
            setAbandonedRemindConfirmOpen(false);
          }
        }}
      />
    </div>
  );
};

export default AdminDashboard;
