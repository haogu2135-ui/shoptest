export interface User {
    id: number;
    username: string;
    email: string;
    phone?: string;
    address?: string;
    role: string;
    roleCode?: string;
    password?: string;
    status?: string;
    createdAt?: string;
}

export interface UserProfile {
    id: number;
    username: string;
    email: string;
    phone?: string;
    role: string;
    roleCode?: string;
}

export interface UserAdminSummary {
    totalUsers: number;
    activeUsers: number;
    bannedUsers: number;
    adminUsers: number;
    customerUsers: number;
    missingEmailUsers: number;
    missingPhoneUsers: number;
    readyUsers: number;
    adminRatioPercent: number;
    healthScore: number;
    checkedAt?: string;
}

export interface AdminUserPage {
    items: User[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
}

export interface AdminRole {
    id?: number;
    code: string;
    name: string;
    description?: string;
    status?: string;
    permissions: string[];
    createdAt?: string;
    updatedAt?: string;
}

export interface DashboardPeriodMetrics {
    netRevenue: number;
    paidOrders: number;
    averageOrderValue: number;
    refundedAmount: number;
}

export interface DashboardPeriodDeltaPercent {
    netRevenue: number | null;
    paidOrders: number | null;
    averageOrderValue: number | null;
    refundedAmount: number | null;
}

export interface DashboardCategoryRevenueItem {
    categoryId?: number | null;
    categoryName: string;
    orders: number;
    quantity: number;
    revenue: number;
}

export interface DashboardBrandRevenueItem {
    brand: string;
    orders: number;
    quantity: number;
    revenue: number;
}

export interface DashboardRepeatBuyerStats {
    uniqueBuyers: number;
    repeatBuyers: number;
    repeatBuyerRate: number;
}

export interface DashboardOrderFunnel {
    created: number;
    paid: number;
    shipped: number;
    completed: number;
    cancelled: number;
    refunded: number;
    avgHoursToShip?: number | null;
}

export interface DashboardCouponRoiItem {
    couponId: number;
    name: string;
    code?: string | null;
    claimed: number;
    redeemed: number;
    redemptionRate: number;
    attributedRevenue: number;
    discountCost: number;
    netRevenue: number;
}

export interface DashboardStockAlertDemandItem {
    productId: number;
    productName: string;
    stock: number;
    activeAlerts: number;
}

export interface AbandonedCartProductItem {
    productId: number;
    productName: string;
    sku?: string | null;
    brand?: string | null;
    stock: number;
    price: number;
    cartUsers: number;
    totalQuantity: number;
    potentialRevenue: number;
}

export interface AbandonedCartInsights {
    staleHours: number;
    abandonedCartCount: number;
    abandonedItemCount: number;
    abandonedValue: number;
    topProducts: AbandonedCartProductItem[];
}

export interface AdminAbandonedCartRemindRequest {
    staleHours?: number;
    limit?: number;
    dryRun?: boolean;
}

export interface AdminAbandonedCartRemindResponse {
    staleHours: number;
    limit: number;
    dryRun: boolean;
    candidates: number;
    eligibleCount: number;
    sent: number;
    skippedCooldown: number;
    failed: number;
    cooldownHours: number;
}

export interface DashboardStats {
    totalProducts: number;
    totalOrders: number;
    totalUsers: number;
    totalRevenue: number;
    grossOrderAmount?: number;
    grossPaidRevenue?: number;
    refundedOrders?: number;
    refundedAmount?: number;
    refundingPayments?: number;
    netRevenue?: number;
    refundRate?: number;
    operationsSlaRiskTotal?: number;
    operationsSlaRisks?: {
        stalePendingPayment?: number;
        delayedShipment?: number;
        returnAwaitingShipment?: number;
        refundDue?: number;
    };
    paidOrders?: number;
    cancelledOrders?: number;
    pendingPaymentOrders?: number;
    pendingShipmentOrders?: number;
    shippedOrders?: number;
    ordersWithTracking?: number;
    ordersWithoutTracking?: number;
    completedOrders?: number;
    activeProducts?: number;
    pendingProducts?: number;
    lowStockProducts?: number;
    averageOrderValue?: number;
    conversionRate?: number;
    days?: number;
    dateRange?: {
        startDate: string;
        endDate: string;
        days: number;
    };
    periodComparison?: {
        current: DashboardPeriodMetrics;
        previous: DashboardPeriodMetrics;
        deltaPercent: DashboardPeriodDeltaPercent;
    };
    categoryRevenueBreakdown?: DashboardCategoryRevenueItem[];
    brandRevenueBreakdown?: DashboardBrandRevenueItem[];
    repeatBuyerStats?: DashboardRepeatBuyerStats;
    orderFunnel?: DashboardOrderFunnel;
    couponRoi?: DashboardCouponRoiItem[];
    topStockAlertDemand?: DashboardStockAlertDemandItem[];
    abandonedCartInsights?: AbandonedCartInsights;
    recentOrders: Order[];
    orderStatusBreakdown: Record<string, number>;
    paymentMethodBreakdown?: Record<string, number>;
    salesTrend?: Array<{ date: string; orders: number; revenue: number }>;
    topProducts?: Array<{ productId: number; productName: string; imageUrl?: string; quantity: number; revenue: number }>;
    lowStockList?: Product[];
}

export interface AdminRegistryInstance {
    serviceId: string;
    host: string;
    port: number;
    secure: boolean;
    uri: string;
    metadata?: Record<string, string>;
}

export interface AdminRegistryServiceSummary {
    serviceId: string;
    instanceCount: number;
    instances: AdminRegistryInstance[];
}

export interface AdminRegistryStatus {
    applicationName: string;
    discoveryEnabled: boolean;
    registerEnabled: boolean;
    nacosServerAddr: string;
    namespace?: string;
    group?: string;
    serverPort?: string;
    configuredIp?: string;
    configuredPort?: string;
    ephemeral?: boolean;
    weight?: string;
    discoveryClientDescription?: string;
    profiles?: string[];
    healthy?: boolean;
    instanceCount?: number;
    knownServices: string[];
    serviceSummaries?: AdminRegistryServiceSummary[];
    instances: AdminRegistryInstance[];
}

export interface AdminSystemStatus {
    status?: string;
    healthy?: boolean;
    ready?: boolean;
    checkedAt?: string;
    application?: {
        name: string;
        runtimeMode: string;
        serverPort: string;
        profiles: string[];
        time: string;
    };
    runtime?: {
        javaVersion: string;
        javaVendor: string;
        osName: string;
        osVersion: string;
        processors: number;
        uptimeMs: number;
        startTimeMs: number;
    };
    memory?: {
        maxBytes: number;
        totalBytes: number;
        freeBytes: number;
        usedBytes: number;
        usedPercent: number;
    };
    disk?: {
        path: string;
        totalBytes: number;
        freeBytes: number;
        usedBytes: number;
        usedPercent: number;
    };
    database: {
        url?: string;
        driver?: string;
        status?: string;
        healthy?: boolean;
        ready?: boolean;
        required?: boolean;
        checkedAt?: string;
        latencyMs?: number;
        error?: string;
    };
    redis?: {
        host?: string;
        port?: string;
        database?: string;
        status?: string;
        healthy?: boolean;
        ready?: boolean;
        required?: boolean;
        checkedAt?: string;
        latencyMs?: number;
        ping?: string;
        error?: string;
    };
    nacos: {
        serverAddr?: string;
        status?: string;
        healthy?: boolean;
        ready?: boolean;
        configEnabled?: boolean;
        discoveryEnabled: boolean;
        registerEnabled: boolean;
        namespace?: string;
        group?: string;
        checkedAt?: string;
        latencyMs?: number;
        serverStatus?: string;
        dataId?: string;
        warnings?: string[];
        errors?: string[];
        error?: string;
    };
    productionConfig?: {
        runtimeMode?: string;
        status?: string;
        healthy?: boolean;
        ready?: boolean;
        required?: boolean;
        checkedAt?: string;
        issues?: string[];
        warnings?: string[];
        checks?: Record<string, {
            status?: string;
            configured?: boolean;
            minLength?: number;
            configuredAccountCount?: number;
            corsOriginCount?: number;
            websocketOriginCount?: number;
            enabledChannelCount?: number;
            availableCheckoutChannelCount?: number;
            webhookRequiredChannelCount?: number;
            webhookReadyChannelCount?: number;
            channels?: Array<{
                code?: string;
                provider?: string;
                available?: boolean;
                refundMode?: string;
                webhookRequired?: boolean;
                webhookReady?: boolean;
                webhookStatus?: string;
                credentialsConfigured?: boolean;
                webhookSecretConfigured?: boolean;
            }>;
        }>;
    };
}

export interface AdminDockerContainer {
    id: string;
    name: string;
    image: string;
    state: string;
    status: string;
    health: string;
    ports: string;
    createdAt: string;
}

export interface AdminDockerStatus {
    available: boolean;
    message?: string;
    checkedAt?: string;
    containers: AdminDockerContainer[];
}

export interface AdminDockerActionResponse {
    success: boolean;
    action: string;
    container: string;
    message?: string;
    checkedAt?: string;
}

export interface AdminConfigCenterSnapshot {
    dataId: string;
    group: string;
    namespace?: string;
    nacosServerAddr: string;
    content: string;
    properties: Record<string, string>;
    effectiveProperties: Record<string, string>;
    appliedKeys: string[];
    sensitiveKeys: string[];
    warnings: string[];
    errors: string[];
    runtimeApplied: boolean;
    nacosPublished: boolean;
    propertyCount: number;
    lastSyncedAt: string;
}

export interface AdminConfigCenterPublishRequest {
    dataId: string;
    group: string;
    namespace?: string;
    content: string;
    applyRuntime: boolean;
}

export interface AdminLogManagementStatus {
    loggerName: string;
    configuredLevel: string;
    effectiveLevel: string;
    debugEnabled: boolean;
    logDirectory?: string | null;
    logFileName: string;
    availableFiles: string[];
    totalLogBytes: number;
}

export interface AdminLogDebugRequest {
    loggerName?: string;
    enabled: boolean;
}

export interface AdminLogPreviewResponse {
    start: string;
    end: string;
    keyword?: string | null;
    level?: string | null;
    limit: number;
    matchedLines: number;
    truncated: boolean;
    lines: string[];
}

export interface AdminTrafficControlStatus {
    rateLimit: {
        enabled: boolean;
        publicPerMinute: number;
        authenticatedPerMinute: number;
        adminPerMinute: number;
        windowSeconds: number;
        activeBuckets: number;
        acceptedRequests: number;
        rejectedRequests: number;
    };
    circuitBreakerConfig: {
        enabled: boolean;
        failureThreshold: number;
        openSeconds: number;
        halfOpenSuccessThreshold: number;
    };
    circuits: Array<{
        name: string;
        state: string;
        failureCount: number;
        halfOpenSuccessCount: number;
        openedUntil?: string;
        lastFailureMessage?: string;
    }>;
}

export interface SystemAlert {
    id: number;
    severity: 'CRITICAL' | 'ERROR' | 'WARNING' | 'INFO' | string;
    status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | string;
    source: string;
    category: string;
    title: string;
    message?: string;
    fingerprint: string;
    metadata?: string;
    occurrenceCount: number;
    firstSeenAt?: string;
    lastSeenAt?: string;
    acknowledgedAt?: string;
    acknowledgedBy?: string;
    resolvedAt?: string;
    resolvedBy?: string;
}

export interface SystemAlertSummary {
    openCount: number;
    acknowledgedCount: number;
    resolvedCount: number;
    openBySeverity: Record<string, number>;
    checkedAt: string;
}

export interface SystemAlertBatchActionResponse {
    action: string;
    requestedCount: number;
    updatedCount: number;
    ignoredCount: number;
    maxBatchSize: number;
    ids: number[];
}

export interface SystemAlertPurgeResponse {
    retentionDays: number;
    deletedCount: number;
    purgedBefore: string;
}

export type AdminBugReportSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type AdminBugReportPriority = 'P0' | 'P1' | 'P2' | 'P3';
export type AdminBugReportStatus = 'OPEN' | 'FIXING' | 'FIXED_PENDING_REGRESSION' | 'REGRESSION_PASSED' | 'REGRESSION_FAILED' | 'CLOSED' | 'NON_ISSUE';

export interface AdminBugReport {
    id: number;
    title: string;
    description: string;
    module: string;
    severity: AdminBugReportSeverity;
    priority: AdminBugReportPriority;
    status: AdminBugReportStatus;
    pageUrl?: string;
    environment?: string;
    reproductionSteps?: string;
    expectedResult?: string;
    actualResult?: string;
    attachmentUrls?: string;
    reporterName?: string;
    assignedTo?: string;
    scanNote?: string;
    fixSummary?: string;
    regressionNote?: string;
    lastScannedAt?: string;
    fixedAt?: string;
    regressionAt?: string;
    closedAt?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface AdminBugAttachmentUploadResponse {
    attachmentUrl: string;
}

export interface AdminBugReportPage {
    items: AdminBugReport[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious: boolean;
}

export interface AdminBugReportSummary {
    totalBugs: number;
    openCount: number;
    fixingCount: number;
    fixedPendingRegressionCount: number;
    regressionPassedCount: number;
    regressionFailedCount: number;
    closedCount: number;
    dueForScanCount: number;
    scanIntervalMinutes: number;
    nextScanAt?: string;
    checkedAt?: string;
    byStatus: Record<string, number>;
    bySeverity: Record<string, number>;
}

export interface IpBlacklistEntry {
    id: number;
    ipAddress: string;
    status: 'MONITORING' | 'BLOCKED' | 'RELEASED' | string;
    source: 'LOGIN' | 'PAYMENT' | 'MANUAL' | string;
    reason?: string;
    failureCount: number;
    firstSeenAt?: string;
    lastSeenAt?: string;
    blockedAt?: string;
    blockedUntil?: string;
    releasedAt?: string;
    releasedBy?: string;
    createdBy?: string;
    createdAt?: string;
    updatedAt?: string;
    legacyOnly?: boolean;
}

export interface IpBlacklistBatchReleaseResponse {
    requestedCount: number;
    releasedCount: number;
    ignoredCount: number;
    maxBatchSize: number;
    ids: number[];
}

export interface IpBlacklistStatus {
    enabled: boolean;
    loginFailureThreshold: number;
    paymentFailureThreshold: number;
    windowMinutes: number;
    blockMinutes: number;
    blockedCount: number;
    monitoringCount: number;
    releasedCount?: number;
    totalCount?: number;
    legacyLoginFailureCount?: number;
}

export interface SiteAnnouncement {
    id?: number;
    title: string;
    content: string;
    linkUrl?: string;
    status: 'ACTIVE' | 'INACTIVE' | string;
    sortOrder?: number;
    startsAt?: string;
    endsAt?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface SiteAnnouncementPublic {
    id?: number;
    title: string;
    content: string;
    linkUrl?: string;
}

export interface SiteAnnouncementAdminPage {
    items: SiteAnnouncement[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious: boolean;
}

export interface SiteAnnouncementAdminSummary {
    totalAnnouncements: number;
    activeAnnouncements: number;
    scheduledAnnouncements: number;
    expiredAnnouncements: number;
    inactiveAnnouncements: number;
    linkedAnnouncements: number;
    maxActiveRows: number;
    titleMaxChars: number;
    contentMaxChars: number;
    linkUrlMaxChars: number;
    checkedAt?: string;
}

export interface Product {
    id: number;
    name: string;
    description: string;
    price: number;
    stock: number;
    categoryId: number;
    imageUrl: string;
    status?: string;
    categoryName?: string;
    isFeatured?: boolean;
    images?: string[];
    brand?: string;
    originalPrice?: number;
    discount?: number;
    limitedTimePrice?: number;
    limitedTimeStartAt?: string;
    limitedTimeEndAt?: string;
    activeLimitedTimeDiscount?: boolean;
    effectivePrice?: number;
    effectiveDiscountPercent?: number;
    freeShipping?: boolean;
    freeShippingThreshold?: number;
    bestSellerRank?: number | null;
    tag?: string;
    rating?: number;
    averageRating?: number;
    positiveRate?: number;
    reviewCount?: number;
    sizes?: string[];
    colors?: string[];
    specifications?: { [key: string]: string };
    detailContent?: ProductDetailBlock[];
    variants?: ProductVariant[];
    optionGroups?: ProductOptionGroup[];
    bundle?: ProductBundleConfig | null;
    localizedContent?: Record<string, unknown> | null;
    warranty?: string;
    shipping?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface AdminProductPage {
    items: Product[];
    total: number;
    totalElements?: number;
    page: number;
    size: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious?: boolean;
}

export interface AdminInventorySummary {
    totalProducts: number;
    outOfStock: number;
    critical: number;
    low: number;
    healthy: number;
    totalUnits: number;
    score: number;
}

export type AdminBatchStockMode = 'SET' | 'INCREASE' | 'DECREASE';

export type InventoryLevelFilter = 'out' | 'critical' | 'low' | 'healthy';

export interface AdminProductBatchStockRequest {
    productIds: number[];
    mode: AdminBatchStockMode;
    amount: number;
}

export interface AdminSingleProductStockRequest {
    mode: AdminBatchStockMode;
    amount: number;
}

export interface AdminSingleProductStockResponse {
    id: number;
    mode: string;
    amount: number;
    stock: number;
    status: string;
    product: Product;
}

export interface AdminProductBatchStockResponse {
    success: number;
    failed: number;
    requested: number;
    max: number;
    updatedIds: number[];
    failedIds: number[];
}

export type AdminProductBatchUpdateMode =
    | 'SET_PRICE'
    | 'PRICE_PERCENT_DELTA'
    | 'SET_ORIGINAL_PRICE'
    | 'SET_CATEGORY'
    | 'SET_FEATURED'
    | 'SET_STATUS';

export interface AdminProductBatchUpdateRequest {
    productIds: number[];
    mode: AdminProductBatchUpdateMode;
    value: number | string | boolean | null;
}

export interface AdminProductFeaturedResponse {
    id: number;
    featured: boolean;
    product: Product;
}

export interface AdminProductCatalogSummary {
    totalProducts: number;
    activeProducts: number;
    inactiveProducts: number;
    pendingProducts: number;
    featuredProducts: number;
    lowStockProducts: number;
    outOfStockProducts: number;
}

export interface AdminProductBatchUpdateResponse {
    mode: AdminProductBatchUpdateMode | string;
    updatedCount: number;
    requestedCount: number;
    updatedIds: number[];
    failedIds: number[];
    max: number;
}

export type InventoryStockLedgerEventType =
    | 'CHECKOUT'
    | 'ORDER_RESERVE'
    | 'ORDER_RESTOCK'
    | 'CANCEL'
    | 'RETURN'
    | 'REFUND'
    | 'SECKILL'
    | 'ADMIN_EDIT'
    | 'BATCH_ADJUST'
    | 'IMPORT'
    | string;

export interface InventoryStockLedgerEntry {
    id: number;
    productId: number;
    eventType: InventoryStockLedgerEventType;
    delta: number;
    stockBefore: number;
    stockAfter: number;
    referenceType?: string | null;
    referenceId?: number | string | null;
    actorName?: string | null;
    reason?: string | null;
    createdAt: string;
}

export interface AdminProductStockLedgerPage {
    items: InventoryStockLedgerEntry[];
    page: number;
    size: number;
    total: number;
    totalPages: number;
}

export interface AdminInventoryLedgerEntry extends InventoryStockLedgerEntry {
    productName?: string;
    sku?: string;
}

export interface AdminInventoryLedgerPage {
    items: AdminInventoryLedgerEntry[];
    page: number;
    size: number;
    total: number;
    totalPages: number;
}

export interface AdminInventoryLedgerCsvExportResult extends AdminCsvExportResult {
    blob: Blob;
    filename: string;
}

export interface ProductPublic {
    id: number;
    name: string;
    description: string;
    price: number;
    stock: number;
    categoryId: number;
    imageUrl: string;
    isFeatured?: boolean;
    images?: string[];
    brand?: string;
    originalPrice?: number;
    discount?: number;
    limitedTimePrice?: number;
    limitedTimeStartAt?: string;
    limitedTimeEndAt?: string;
    activeLimitedTimeDiscount?: boolean;
    effectivePrice?: number;
    effectiveDiscountPercent?: number;
    freeShipping?: boolean;
    freeShippingThreshold?: number;
    bestSellerRank?: number | null;
    tag?: string;
    status?: string;
    averageRating?: number;
    positiveRate?: number;
    reviewCount?: number;
    specifications?: { [key: string]: string };
    specificationItems?: { [key: string]: string };
    i18n?: Record<string, Record<string, string>>;
    detailContent?: ProductDetailBlock[];
    variants?: ProductVariant[];
    optionGroups?: ProductOptionGroup[];
    bundle?: ProductBundleConfig | null;
    localizedContent?: Record<string, unknown> | null;
    warranty?: string;
    shipping?: string;
}

export interface ProductPublicPage {
    items: ProductPublic[];
    total: number;
    totalElements?: number;
    page: number;
    size: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious?: boolean;
}

export type BoughtTogetherSource = 'CO_PURCHASE' | 'CATEGORY_FALLBACK';

export interface BoughtTogetherProduct extends ProductPublic {
    coPurchaseCount: number;
    source: BoughtTogetherSource | string;
}

export interface BoughtTogetherResponse {
    productId: number;
    items: BoughtTogetherProduct[];
}

export interface SeckillItem {
    id: number;
    productId: number;
    productName?: string;
    imageUrl?: string;
    originalPrice?: number;
    seckillPrice: number;
    quota: number;
    sold: number;
    remaining: number;
    limitPerUser: number;
    userClaimedQuantity?: number;
    remainingUserQuota?: number;
    canPurchase?: boolean;
    productStock?: number;
    optionGroups?: Array<{ name: string; values?: string[]; options?: string[] }>;
    variants?: ProductVariant[];
}

export interface SeckillCampaign {
    id: number;
    title: string;
    subtitle?: string;
    bannerUrl?: string;
    status: string;
    state: 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'UPCOMING' | 'ONGOING' | 'ENDED' | string;
    startAt: string;
    endAt: string;
    items: SeckillItem[];
}

export interface SeckillItemWritePayload {
    productId: number;
    seckillPrice: number;
    quota: number;
    limitPerUser: number;
}

export interface SeckillCampaignWritePayload {
    title: string;
    subtitle?: string;
    bannerUrl?: string;
    status: 'DRAFT' | 'PUBLISHED' | 'PAUSED';
    startAt: string;
    endAt: string;
    items: SeckillItemWritePayload[];
}

export interface SeckillCampaignSummary {
    totalCampaigns: number;
    draftCampaigns: number;
    publishedCampaigns: number;
    pausedCampaigns: number;
    activeNowCampaigns: number;
    upcomingCampaigns: number;
    endedCampaigns: number;
    totalReservedStock: number;
    totalRemainingStock: number;
}

export interface ProductBundleConfig {
    stockUnits?: number;
    stockUnitsAutomatic?: boolean;
    enabled?: boolean;
    title?: string;
    price?: number;
    items?: ProductBundleItem[];
}

export interface ProductOptionGroup {
    name: string;
    values?: string[];
    options: string[];
}

export interface ProductBundleItem {
    name: string;
    quantity?: number;
    productId?: number;
}

export interface ProductVariant {
    sku?: string;
    options: Record<string, string>;
    price: number;
    stock?: number;
    imageUrl?: string;
}

export interface ProductDetailBlock {
    type: 'text' | 'image' | 'video';
    content?: string;
    url?: string;
    caption?: string;
}

export type ProductMutationPayload = Omit<
    Partial<Product>,
    | 'images'
    | 'specifications'
    | 'detailContent'
    | 'variants'
    | 'limitedTimeStartAt'
    | 'limitedTimeEndAt'
    | 'originalPrice'
    | 'discount'
    | 'limitedTimePrice'
    | 'freeShippingThreshold'
    | 'bestSellerRank'
    | 'tag'
    | 'brand'
> & {
    images?: Product['images'] | null;
    specifications?: Product['specifications'] | null;
    detailContent?: Product['detailContent'] | null;
    variants?: Product['variants'] | null;
    limitedTimeStartAt?: Product['limitedTimeStartAt'] | null;
    limitedTimeEndAt?: Product['limitedTimeEndAt'] | null;
    originalPrice?: Product['originalPrice'] | null;
    discount?: Product['discount'] | null;
    limitedTimePrice?: Product['limitedTimePrice'] | null;
    freeShippingThreshold?: Product['freeShippingThreshold'] | null;
    bestSellerRank?: number | null;
    tag?: Product['tag'] | null;
    brand?: Product['brand'] | null;
};

export interface ProductImportRowError {
    rowNumber: number;
    field?: string;
    message: string;
}

export interface ProductImportResult {
    importId?: string;
    fileSha256?: string;
    status?: 'PREVIEW_READY' | 'PREVIEW_BLOCKED' | 'APPLIED' | 'REJECTED' | string;
    totalRows: number;
    created: number;
    updated: number;
    failed: number;
    updateFields?: string[];
    maxRows?: number;
    maxFileSizeBytes?: number;
    preview?: boolean;
    readyToImport?: boolean;
    applied?: boolean;
    truncatedErrors?: boolean;
    errors: string[];
    rowErrors?: ProductImportRowError[];
}

export interface ProductImportHistoryEntry {
    auditLogId: number;
    action: string;
    result: string;
    filename?: string;
    importId?: string;
    fileSha256?: string;
    status?: 'PREVIEW_READY' | 'PREVIEW_BLOCKED' | 'APPLIED' | 'REJECTED' | string;
    sizeBytes: number;
    totalRows: number;
    created: number;
    updated: number;
    failed: number;
    updateFields?: string[];
    preview: boolean;
    readyToImport: boolean;
    applied?: boolean;
    message?: string;
    createdAt: string;
}

export interface ProductUrlImportPreview {
    sourceUrl: string;
    sourceHost?: string;
    name?: string;
    description?: string;
    price?: number;
    originalPrice?: number;
    currency?: string;
    imageUrl?: string;
    images?: string[];
    brand?: string;
    confidenceScore?: number;
    warnings?: string[];
    blockedImages?: string[];
}

export interface Category {
    id: number;
    name: string;
    description?: string;
    localizedContent?: Record<string, { name?: string; description?: string }> | null;
    parentId?: number | null;
    level?: number;
    imageUrl?: string;
    productCount?: number;
    children?: Category[];
}

export interface CategoryPublic {
    id: number;
    name: string;
    description?: string;
    parentId?: number | null;
    level?: number;
    imageUrl?: string;
    productCount?: number;
    localizedContent?: Record<string, { name?: string; description?: string }> | null;
}

export interface CategoryTreeNode extends CategoryPublic {
    children: CategoryTreeNode[];
}

export interface Brand {
    id: number;
    name: string;
    description?: string;
    logoUrl?: string;
    websiteUrl?: string;
    status?: string;
    sortOrder?: number;
    createdAt?: string;
    updatedAt?: string;
}

export interface BrandPublic {
    id: number;
    name: string;
    description?: string;
    logoUrl?: string;
    websiteUrl?: string;
    productCount?: number;
}

export interface CartItem {
    id: number;
    productId: number;
    quantity: number;
    productName: string;
    imageUrl: string;
    price: number;
    stock?: number;
    productStatus?: string;
    freeShipping?: boolean;
    freeShippingThreshold?: number;
    selectedSpecs?: string;
}

export interface CartMergeItemPayload {
    sourceLineId?: number;
    productId: number;
    quantity: number;
    selectedSpecs?: string;
    variantKey?: string;
    sku?: string;
}

export interface CartMergeFailure {
    index: number;
    productId?: number | null;
    selectedSpecs?: string | null;
    error: string;
}

export interface CartMergeResponse {
    addedQuantity?: number;
    requested: number;
    merged: number;
    failed: number;
    failures: CartMergeFailure[];
    items: CartItem[];
}

export interface CartSpecsUpdateResponse {
    item: CartItem | null;
    items: CartItem[];
    merged: boolean;
}

export interface SavedCartItem {
    id: number;
    productId: number;
    quantity: number;
    selectedSpecs?: string | null;
    productName?: string;
    imageUrl?: string;
    price?: number;
    effectivePrice?: number;
    stock?: number;
    productStatus?: string;
    freeShipping?: boolean;
    freeShippingThreshold?: number;
    createdAt?: string;
    updatedAt?: string;
}

export interface SavedCartItemPayload {
    productId: number;
    quantity?: number;
    selectedSpecs?: string | null;
}

export interface SavedCartMoveResponse {
    message?: string;
    cartItems: CartItem[];
    savedItems: SavedCartItem[];
}

export interface SavedCartClearResponse {
    message?: string;
    deletedCount: number;
    savedItems: SavedCartItem[];
}

export interface SavedCartMoveAllSkippedItem {
    id: number;
    productId: number;
    productName?: string;
    reason?: string;
}

export interface SavedCartMoveAllResponse {
    message?: string;
    movedCount: number;
    skippedCount: number;
    skippedItems: SavedCartMoveAllSkippedItem[];
    cartItems: CartItem[];
    savedItems: SavedCartItem[];
}

export interface Order {
    id: number;
    orderNo?: string;
    userId?: number;
    customerUsername?: string;
    customerEmail?: string;
    customerPhone?: string;
    customerDisplayName?: string;
    customerType?: 'REGISTERED' | 'GUEST' | string;
    totalAmount: number;
    originalAmount?: number;
    discountAmount?: number;
    shippingFee?: number;
    userCouponId?: number;
    couponId?: number;
    couponName?: string;
    status: string;
    shippingAddress?: string;
    customerNote?: string | null;
    recipientName?: string;
    recipientPhone?: string;
    contactEmail?: string;
    paymentMethod?: string;
    currency?: string;
    trackingNumber?: string;
    trackingCarrierCode?: string;
    trackingCarrierName?: string;
    returnTrackingNumber?: string;
    returnReason?: string;
    returnImageUrls?: string[] | string | null;
    returnRejectionReason?: string | null;
    refundedAmount?: number;
    invoiceRequested?: boolean;
    taxRfc?: string | null;
    taxLegalName?: string | null;
    taxCfdiUse?: string | null;
    taxPostalCode?: string | null;
    taxRegime?: string | null;
    returnRequestedAt?: string;
    returnApprovedAt?: string;
    returnRejectedAt?: string;
    returnShippedAt?: string;
    returnedAt?: string;
    returnable?: boolean;
    returnDeadline?: string;
    guestOrder?: boolean;
    refundedAt?: string;
    shippedAt?: string;
    completedAt?: string;
    username?: string;
    orderItems?: OrderItem[];
    createdAt?: string;
    updatedAt?: string;
}

export interface OrderCustomer {
    id: number;
    orderNo?: string;
    totalAmount: number;
    originalAmount?: number;
    discountAmount?: number;
    shippingFee?: number;
    couponName?: string;
    status: string;
    shippingAddress?: string;
    customerNote?: string | null;
    recipientName?: string;
    recipientPhone?: string;
    contactEmail?: string;
    paymentMethod?: string;
    currency?: string;
    trackingNumber?: string;
    trackingCarrierCode?: string;
    trackingCarrierName?: string;
    returnTrackingNumber?: string;
    returnReason?: string;
    returnImageUrls?: string[] | string | null;
    returnRejectionReason?: string | null;
    refundedAmount?: number;
    invoiceRequested?: boolean;
    taxRfc?: string | null;
    taxLegalName?: string | null;
    taxCfdiUse?: string | null;
    taxPostalCode?: string | null;
    taxRegime?: string | null;
    returnRequestedAt?: string;
    returnApprovedAt?: string;
    returnRejectedAt?: string;
    returnShippedAt?: string;
    returnedAt?: string;
    returnable?: boolean;
    returnDeadline?: string;
    guestOrder?: boolean;
    refundedAt?: string;
    shippedAt?: string;
    completedAt?: string;
    createdAt?: string;
}

export interface OrderTrackResult {
    order: OrderCustomer;
    items: OrderItemCustomer[];
    detailsRestricted?: boolean;
    restrictionReason?: string;
    guestAccessToken?: string;
}

export interface AdminOrderPage {
    items: Order[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
    summary?: Record<string, number>;
}

export interface AdminReviewPage {
    items: Review[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
    summary?: Record<string, number>;
}

export interface AdminOrderBatchShipFailure {
    orderId?: number;
    input?: string;
    reason: string;
}

export interface AdminOrderBatchShipResponse {
    requestedCount: number;
    success: number;
    failed: number;
    maxBatchSize: number;
    trackingPrefix?: string;
    trackingCarrierCode?: string;
    failures: AdminOrderBatchShipFailure[];
}

export interface AdminOrderBatchShipCsvRowError {
    rowNumber: number;
    orderNo?: string | null;
    reason: string;
}

export interface AdminOrderBatchShipCsvResponse {
    totalRows: number;
    preview: boolean;
    shipped: number;
    failed: number;
    rowErrors: AdminOrderBatchShipCsvRowError[];
}

export interface AdminOrderInternalNote {
    id: number;
    orderId: number;
    authorId?: number | null;
    authorName: string;
    content: string;
    createdAt: string;
}

export interface AdminOrderTimelineEvent {
    type: string;
    source: string;
    title: string;
    detail?: string | null;
    actor?: string | null;
    timestamp: string;
    metadata?: Record<string, unknown> | string | null;
}

export interface OrderReorderAdjustedItem {
    productId: number;
    productName: string;
    requestedQty: number;
    addedQty: number;
}

export interface OrderReorderUnavailableItem {
    productId: number;
    productName: string;
    reason: string;
}

export interface OrderReorderPriceChangeItem {
    productId: number;
    productName: string;
    oldPrice: number;
    currentPrice: number;
}

export interface OrderReorderResponse {
    addedCount: number;
    adjustedItems: OrderReorderAdjustedItem[];
    unavailableItems: OrderReorderUnavailableItem[];
    priceChanges: OrderReorderPriceChangeItem[];
    cartItems: CartItem[];
}

export interface OrderReorderPreviewItem {
    productId: number;
    productName: string;
    selectedSpecs?: Record<string, string> | string | null;
    requestedQty: number;
    addableQty: number;
    unitPrice: number;
    lineTotal: number;
    adjusted?: boolean;
}

export interface OrderReorderPreviewResponse {
    orderId: number;
    orderNo: string;
    totalItems: number;
    purchasableCount: number;
    purchasableItems: OrderReorderPreviewItem[];
    adjustedItems: OrderReorderAdjustedItem[];
    unavailableItems: OrderReorderUnavailableItem[];
    priceChanges: OrderReorderPriceChangeItem[];
    currentSubtotal: number;
    canReorder: boolean;
}

export interface LogisticsTrackEvent {
    time?: string;
    location?: string;
    description: string;
}

export interface LogisticsTrackResponse {
    trackingNumber: string;
    carrier?: string;
    status: string;
    summary?: string;
    events: LogisticsTrackEvent[];
}

export interface LogisticsCarrier {
    id: number;
    name: string;
    trackingCode: string;
    status: string;
    sortOrder?: number;
    createdAt?: string;
    updatedAt?: string;
}

export interface CouponPublic {
    id: number;
    name: string;
    code?: string | null;
    couponType: 'FULL_REDUCTION' | 'DISCOUNT';
    thresholdAmount?: number;
    reductionAmount?: number;
    /** For DISCOUNT coupons this stores the payable percent: 90 means pay 90%, i.e. 10% off. */
    discountPercent?: number;
    maxDiscountAmount?: number;
    remainingQuantity?: number | null;
    startAt?: string;
    endAt?: string;
    description?: string;
    applicableScope?: 'ALL' | 'CATEGORY' | 'PRODUCT' | string;
    applicableCategoryIds?: number[] | null;
    applicableProductIds?: number[] | null;
    maxClaimsPerUser?: number;
    userClaimedCount?: number;
    claimedByCurrentUser?: boolean;
    canClaim?: boolean;
}

export interface Coupon extends CouponPublic {
    scope?: 'PUBLIC' | 'ASSIGNED' | 'PRIVATE';
    status?: string;
    totalQuantity?: number;
    claimedQuantity?: number;
}

export interface AdminCouponPage {
    items: Coupon[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
    summary?: CouponAdminSummary;
}

export interface CouponAdminSummary {
    totalCoupons: number;
    activeCoupons: number;
    inactiveCoupons: number;
    publicActiveCoupons: number;
    expiringSoonCoupons: number;
    lowRemainingCoupons: number;
    maxSearchRows: number;
    maxGrantUsers: number;
    maxPublicRows: number;
    walletMaxRows: number;
    availableMaxRows: number;
    nameMaxChars: number;
    descriptionMaxChars: number;
    totalQuantityMax: number;
    expiringSoonDays: number;
    lowRemainingThreshold: number;
    checkedAt?: string;
}

export interface AdminCouponBatchStatusResponse {
    requested: number;
    updated: number;
    missingIds: number[];
    status: 'ACTIVE' | 'INACTIVE';
}

export interface PetBirthdayCouponConfig {
    id: number;
    enabled: boolean;
    namePrefix: string;
    couponType: 'FULL_REDUCTION' | 'DISCOUNT';
    thresholdAmount?: number;
    reductionAmount?: number;
    /** For DISCOUNT coupons this stores the payable percent: 90 means pay 90%, i.e. 10% off. */
    discountPercent?: number;
    maxDiscountAmount?: number;
    validDays: number;
    maxBenefitsPerUser: number;
    totalQuantityPerCoupon?: number;
    description?: string;
    createdAt?: string;
    updatedAt?: string;
}

export interface UserCoupon {
    id: number;
    couponId: number;
    code?: string | null;
    status: string;
    claimedAt?: string;
    usedAt?: string;
    couponName: string;
    couponType: 'FULL_REDUCTION' | 'DISCOUNT';
    thresholdAmount?: number;
    reductionAmount?: number;
    /** For DISCOUNT coupons this stores the payable percent: 90 means pay 90%, i.e. 10% off. */
    discountPercent?: number;
    maxDiscountAmount?: number;
    startAt?: string;
    endAt?: string;
    description?: string;
    applicableScope?: 'ALL' | 'CATEGORY' | 'PRODUCT' | string;
    applicableCategoryIds?: number[] | null;
    applicableProductIds?: number[] | null;
    maxClaimsPerUser?: number;
    userClaimedCount?: number;
}

export interface CouponQuote {
    subtotal: number;
    discountAmount: number;
    shippingFee?: number;
    payableAmount: number;
    selectedUserCouponId?: number;
    appliedCouponCode?: string | null;
    appliedCouponName?: string | null;
    availableCoupons: UserCoupon[];
}

export interface OrderMySummary {
    all: number;
    pendingPayment: number;
    pendingShipment: number;
    shipped: number;
    completed: number;
    afterSales: number;
    cancelled: number;
}

export interface GuestPromoQuoteItem {
    productId: number;
    quantity: number;
    unitPrice?: number;
    selectedSpecs?: string;
}

export interface GuestPromoQuoteRequest {
    code: string;
    subtotal?: number;
    shippingFee?: number;
    items?: GuestPromoQuoteItem[];
}

export interface GuestPromoQuoteResponse {
    valid: boolean;
    code: string;
    couponName: string | null;
    subtotal: number;
    discountAmount: number;
    finalAmount: number;
    reason: string | null;
    reasonCode?: string | null;
}

export interface OrderItem {
    id: number;
    orderId?: number;
    productId: number;
    quantity: number;
    returnedQuantity?: number;
    price: number;
    productName: string;
    imageUrl: string;
    selectedSpecs?: string;
    createdAt?: string;
}

export interface OrderItemCustomer {
    id: number;
    productId: number;
    quantity: number;
    returnedQuantity?: number;
    price: number;
    productName: string;
    imageUrl: string;
    selectedSpecs?: string;
    createdAt?: string;
}

export interface UserAddress {
    id: number;
    recipientName: string;
    phone: string;
    region?: string[];
    postalCode?: string;
    detailAddress?: string;
    address: string;
    isDefault: boolean;
    createdAt?: string;
    updatedAt?: string;
}

export interface WishlistItem {
    id: number;
    productId: number;
    productName: string;
    imageUrl: string;
    productPrice: number;
    originalPrice?: number | null;
    effectivePrice?: number | null;
    discount?: number | null;
    inStock?: boolean;
    stock?: number;
    productStatus?: string;
    requiresSelection?: boolean;
    createdAt?: string;
}

export interface WishlistMoveToCartSkippedItem {
    productId: number;
    productName: string;
    reason: 'REQUIRES_SELECTION' | 'OUT_OF_STOCK' | 'UNAVAILABLE' | string;
}

export interface WishlistMoveToCartResponse {
    addedCount: number;
    skippedItems: WishlistMoveToCartSkippedItem[];
}

export interface WishlistSummaryResponse {
    totalCount: number;
    inStockCount: number;
    outOfStockCount: number;
    onSaleCount: number;
    totalSavings: number;
}

export interface WishlistClearResponse {
    message?: string;
    deleted: number;
}

export interface CartSummaryResponse {
    itemCount: number;
    lineCount: number;
    inStockLineCount: number;
    unavailableLineCount: number;
    subtotal: number;
    originalSubtotal: number;
    productSavings: number;
    freeShippingThreshold: number;
    freeShippingQualified: boolean;
    amountToFreeShipping: number;
}

export interface CartUnavailableClearResponse {
    message?: string;
    removedCount: number;
    removedProductIds: number[];
}

export interface BrowsingHistoryItemResponse {
    id?: number;
    productId: number;
    productName?: string;
    imageUrl?: string | null;
    price?: number;
    effectivePrice?: number;
    originalPrice?: number | null;
    discount?: number;
    categoryId?: number | null;
    brand?: string | null;
    stock?: number;
    inStock?: boolean;
    requiresSelection?: boolean;
    status?: string;
    viewCount?: number;
    lastViewedAt?: string;
}

export interface OrderMilestoneEvent {
    type?: string;
    source?: string;
    eventType?: string;
    category?: string;
    title?: string | null;
    detail?: string | null;
    actor?: string | null;
    timestamp?: string | null;
    metadata?: Record<string, unknown> | null;
}

export interface OrderReceiptResponse {
    id: number;
    orderNo: string;
    status: string;
    guestOrder?: boolean;
    customerName?: string | null;
    contactEmail?: string | null;
    recipientName?: string | null;
    recipientPhone?: string | null;
    shippingAddress?: string | null;
    paymentMethod?: string | null;
    paymentChannel?: string | null;
    paymentStatus?: string | null;
    transactionId?: string | null;
    paidAt?: string | null;
    originalAmount?: number | null;
    discountAmount?: number | null;
    shippingFee?: number | null;
    refundedAmount?: number | null;
    totalAmount: number;
    couponName?: string | null;
    currency?: string | null;
    invoiceRequested?: boolean;
    taxRfc?: string | null;
    taxLegalName?: string | null;
    taxCfdiUse?: TaxCfdiUseCode | string | null;
    taxPostalCode?: string | null;
    taxRegime?: string | null;
    trackingNumber?: string | null;
    trackingCarrierName?: string | null;
    shippedAt?: string | null;
    completedAt?: string | null;
    createdAt?: string | null;
    items?: OrderItemCustomer[];
}

export interface AppNotification {
    id: number;
    type: string;
    title: string;
    message: string;
    contentFormat?: 'TEXT' | 'HTML';
    isRead: boolean;
    createdAt?: string;
}

export interface NotificationSummaryResponse {
    total: number;
    unread: number;
    byType: Record<string, number>;
    unreadByType: Record<string, number>;
}

export interface AdminNotificationSummary {
    totalNotifications: number;
    unreadNotifications: number;
    readNotifications: number;
    byType: Record<string, number>;
}

export interface AdminNotificationSendPayload {
    userIds: number[];
    type?: string;
    title: string;
    message: string;
    contentFormat?: 'TEXT' | 'HTML';
}

export interface AdminNotificationSendResponse {
    requested: number;
    sent: number;
    skippedUserIds: number[];
}

export interface AdminNotificationCleanupResponse {
    deleted: number;
    olderThanDays: number;
}

export interface PetProfile {
    id: number;
    name: string;
    petType: 'DOG' | 'CAT' | 'SMALL_PET';
    breed?: string;
    birthday?: string;
    weight?: number;
    size?: 'SMALL' | 'MEDIUM' | 'LARGE';
    lifeStage?: 'JUNIOR' | 'ADULT' | 'SENIOR' | null;
    ageMonths?: number | null;
}

export interface PetGalleryPhotoPublic {
    id: number;
    username: string;
    imageUrl: string;
    likeCount?: number;
    likedByMe?: boolean;
    canDelete?: boolean;
    createdAt?: string;
}

export interface AdminPetGalleryPhoto extends PetGalleryPhotoPublic {
    userId?: number;
    originalFilename?: string;
    contentType?: string;
    fileSize?: number;
    ipAddress?: string;
    status?: string;
    source?: string;
}

export interface AdminPetGalleryPage {
    items: AdminPetGalleryPhoto[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
    summary?: Record<string, number>;
}

export interface PetGalleryQuota {
    limit: number;
    remaining: number;
    canUpload: boolean;
}

export interface Review {
    id: number;
    userId: number;
    productId: number;
    productName?: string;
    productImageUrl?: string;
    rating: number;
    comment: string;
    imageUrls?: string[];
    selectedSpecs?: string | null;
    status?: string;
    username: string;
    createdAt: string;
    updatedAt?: string;
    orderId?: number;
    adminReply?: string;
    repliedAt?: string;
    helpfulCount?: number;
    userHasVoted?: boolean;
    reportedCount?: number;
    user?: User;
    product?: Product;
}

export interface PublicReview {
    id: number;
    productId: number;
    rating: number;
    comment: string;
    imageUrls?: string[];
    selectedSpecs?: string | null;
    status?: 'APPROVED' | 'PENDING' | 'HIDDEN' | string;
    username: string;
    createdAt: string;
    updatedAt?: string;
    adminReply?: string;
    repliedAt?: string;
    helpfulCount?: number;
    userHasVoted?: boolean;
    userHasReported?: boolean;
    editableByCurrentUser?: boolean;
}

export interface ReviewReportResponse {
    reviewId: number;
    reportedCount: number;
    alreadyReported: boolean;
}

export interface CustomerReviewItem {
    id: number;
    productId: number;
    productName?: string;
    productImageUrl?: string | null;
    orderId?: number | null;
    rating: number;
    comment: string;
    imageUrls?: string[];
    status?: 'APPROVED' | 'PENDING' | 'HIDDEN' | string;
    adminReply?: string | null;
    repliedAt?: string | null;
    helpfulCount?: number;
    editableByCurrentUser?: boolean;
    selectedSpecs?: string | null;
    createdAt: string;
    updatedAt?: string | null;
}

export interface CustomerReviewPage {
    items: CustomerReviewItem[];
    total: number;
    page: number;
    number?: number;
    size: number;
    totalPages: number;
    hasNext: boolean;
}

export interface CatalogBrandFacet {
    name: string;
    count: number;
}

export interface CatalogValueFacet {
    value: string;
    count: number;
}

export interface CatalogFacetsResponse {
    totalMatching: number;
    minPrice?: number | null;
    maxPrice?: number | null;
    inStockCount: number;
    discountCount: number;
    brands: CatalogBrandFacet[];
    petSizes: CatalogValueFacet[];
    materials: CatalogValueFacet[];
    colors: CatalogValueFacet[];
    petTypes?: CatalogValueFacet[];
    lifeStages?: CatalogValueFacet[];
    ratingThresholds: Record<string, number>;
}

export interface ReviewRecentPhoto {
    url: string;
    reviewId: number;
    username: string;
    rating: number;
    commentSnippet?: string | null;
}

export interface ReviewRatingDistribution {
    '5': number;
    '4': number;
    '3': number;
    '2': number;
    '1': number;
    [key: string]: number;
}

export interface ReviewStatsSummary {
    productId: number;
    totalCount: number;
    averageRating: number;
    withPhotosCount: number;
    distribution: ReviewRatingDistribution;
    recentPhotos?: ReviewRecentPhoto[];
}

export interface ReviewHelpfulToggleResponse {
    reviewId: number;
    helpfulCount: number;
    voted: boolean;
}

export type ReviewSortOption = 'newest' | 'highest' | 'lowest' | 'helpful';

export interface SearchSuggestCategory {
    id: number;
    name: string;
    iconUrl?: string | null;
    productCount: number;
}

export interface SearchSuggestProduct {
    id: number;
    name: string;
    price: number;
    originalPrice?: number | null;
    effectivePrice: number;
    imageUrl?: string | null;
    brand?: string | null;
    rating: number;
    averageRating: number;
    stock: number;
}

export interface SearchSuggestResponse {
    keywords: string[];
    categories: SearchSuggestCategory[];
    products: SearchSuggestProduct[];
}

export interface SearchTrendingCategory {
    id: number;
    name: string;
    imageUrl?: string | null;
    productCount: number;
}

export interface SearchTrendingResponse {
    keywords: string[];
    categories: SearchTrendingCategory[];
}

export interface ReviewableOrder {
    id: number;
    orderNo?: string;
    createdAt?: string;
    completedAt?: string;
}

export interface ProductQuestion {
    id: number;
    productId: number;
    productName?: string;
    userId?: number;
    username?: string;
    question: string;
    answer?: string;
    answeredBy?: number;
    answeredAt?: string;
    createdAt: string;
    product?: Product;
}

export type ProductQuestionSortOption = 'newest' | 'helpful';

export interface ProductQuestionPublic {
    id: number;
    productId: number;
    question: string;
    answer?: string;
    answeredAt?: string;
    createdAt: string;
    helpfulCount?: number;
    userHasVotedHelpful?: boolean;
}

export interface ProductQuestionHelpfulResponse {
    questionId: number;
    helpfulCount: number;
    helpful: boolean;
}

export interface CustomerQuestionItem {
    id: number;
    productId: number;
    productName?: string;
    productImageUrl?: string | null;
    question: string;
    answer?: string | null;
    answeredAt?: string | null;
    createdAt: string;
}

export interface CustomerQuestionPage {
    items: CustomerQuestionItem[];
    total: number;
    page: number;
    number?: number;
    size: number;
    totalPages: number;
    hasNext: boolean;
}

export interface ProductQuestionAdminSummary {
    totalQuestions: number;
    unansweredQuestions: number;
    answeredQuestions: number;
    staleUnansweredQuestions: number;
    staleHours: number;
    maxAdminRows: number;
    responseScore: number;
    checkedAt?: string;
}

export interface PaymentCustomer {
    id: number;
    orderId: number;
    orderNo: string;
    amount: number;
    channel: string;
    currency?: string;
    status: string;
    paymentUrl?: string;
    transactionId?: string;
    expiresAt?: string;
    paidAt?: string;
    refundedAt?: string;
    refundedAmount?: number;
    createdAt: string;
    updatedAt?: string;
}

export interface AdminPayment extends PaymentCustomer {
    providerReference?: string;
    refundReference?: string;
    callbackAt?: string;
}

export interface PaymentChannel {
    code: string;
    displayName: string;
    name?: string;
    labelKey?: string;
    descriptionKey?: string;
    market?: 'CN' | 'MX' | 'GLOBAL' | string;
    currency?: string;
    badgeKey?: string;
    sortOrder?: number;
    recommended?: boolean;
    recommendedCountry?: string;
}

export interface AppConfig {
    emailCodeEnabled?: boolean;
    defaultShippingFee?: number;
    freeShippingThreshold?: number;
    returnWindowDays?: number;
    baseCurrency?: string;
    fxRates?: Record<string, number>;
    fxUpdatedAt?: string | null;
}

export type TaxCfdiUseCode =
    | 'G01'
    | 'G03'
    | 'I01'
    | 'I02'
    | 'I03'
    | 'I04'
    | 'I05'
    | 'I06'
    | 'I07'
    | 'I08'
    | 'D01'
    | 'D02'
    | 'D03'
    | 'D04'
    | 'D05'
    | 'D06'
    | 'D07'
    | 'D08'
    | 'D09'
    | 'D10'
    | 'S01'
    | 'CP01'
    | 'CN01';

export interface OrderInvoicePayload {
    invoiceRequested: boolean;
    taxRfc?: string | null;
    taxLegalName?: string | null;
    taxCfdiUse?: string | null;
    taxPostalCode?: string | null;
    taxRegime?: string | null;
}

export interface GuestOrderCredentials {
    email?: string;
    guestEmail?: string;
    orderNo?: string;
    guestAccessToken?: string;
}

export interface OrderCancelResponse {
    message?: string;
    status?: 'CANCELLED' | 'REFUNDED' | string;
    refunded?: boolean;
}

export interface OrderShippingAddressUpdatePayload {
    shippingAddress: string;
    recipientName?: string;
    recipientPhone?: string;
    customerNote?: string | null;
}

export interface OrderReturnItemSelection {
    orderItemId: number;
    quantity: number;
}

export interface OrderReturnRequestPayload {
    reason: string;
    imageUrls?: string[];
    items?: OrderReturnItemSelection[];
}

export interface ReturnPreviewLineBreakdown {
    orderItemId: number;
    productName: string;
    maxReturnableQty: number;
    requestedQty: number;
    estimatedLineRefund: number;
}

export interface ReturnPreviewResponse {
    estimatedRefundAmount: number;
    remainingRefundable: number;
    isFullReturn: boolean;
    withinReturnWindow: boolean;
    returnDeadline: string | null;
    willReleaseCoupon: boolean;
    estimatedLoyaltyClawbackPoints: number;
    lineBreakdown: ReturnPreviewLineBreakdown[];
}

export interface StockAlert {
    id: number;
    userId?: number;
    productId: number;
    productName?: string;
    imageUrl?: string;
    price?: number;
    stock?: number;
    productStatus?: string;
    status: 'ACTIVE' | 'NOTIFIED' | string;
    email?: string | null;
    inStock?: boolean;
    createdAt?: string;
    notifiedAt?: string | null;
}

export type StockAlertSyncResponse = StockAlert[];

export interface StockAlertSummaryResponse {
    total: number;
    activeCount: number;
    notifiedCount: number;
    inStockCount: number;
    maxAlerts?: number;
}

export interface StockAlertCheckResponse {
    productId: number;
    subscribed: boolean;
    status: 'ACTIVE' | 'NOTIFIED' | string | null;
}

export interface StockAlertClearNotifiedResponse {
    deleted: number;
    message?: string;
}

export interface SiteAnnouncementBatchStatusResponse {
    requested: number;
    updated: number;
    failed: number;
    max: number;
    status: string;
}

export interface ReviewUpdatePayload {
    rating: number;
    comment: string;
    imageUrls?: string[];
}

export interface UserDataExport {
    exportedAt?: string;
    profile?: UserProfile & Record<string, unknown>;
    addresses?: UserAddress[];
    pets?: PetProfile[];
    orders?: OrderCustomer[];
    reviews?: PublicReview[];
    wishlist?: WishlistItem[];
    coupons?: UserCoupon[];
    stockAlerts?: StockAlert[];
    notifications?: AppNotification[];
    supportSessions?: SupportSessionCustomer[];
    [key: string]: unknown;
}

export interface UserDeactivatePayload {
    currentPassword?: string;
    emailCode?: string;
    refreshToken?: string | null;
}

export interface UserDeactivateResponse {
    message?: string;
    deactivated?: boolean;
}

export interface SecurityAuditLog {
    id: number;
    action: string;
    result: string;
    actorUserId?: number;
    actorUsername?: string;
    actorRole?: string;
    resourceType?: string;
    resourceId?: string;
    ipAddress?: string;
    userAgent?: string;
    message?: string;
    metadata?: string;
    createdAt: string;
}

export interface SecurityAuditSummaryGroupCount {
    name: string;
    count: number;
}

export interface SecurityAuditSummary {
    startAt: string;
    endAt: string;
    totalCount: number;
    successCount: number;
    failureCount: number;
    defaultRangeHours: number;
    maxRangeHours: number;
    maxSearchRows: number;
    maxExportRows: number;
    byResult: SecurityAuditSummaryGroupCount[];
    topActions: SecurityAuditSummaryGroupCount[];
    topActors: SecurityAuditSummaryGroupCount[];
    topIpAddresses: SecurityAuditSummaryGroupCount[];
    checkedAt?: string;
}

export interface SecurityAuditPurgeResponse {
    retentionDays: number;
    deletedCount: number;
    purgedBefore: string;
}

export interface SupportSessionCustomer {
    id: number;
    assignedAdminName?: string;
    orderNo?: string | null;
    status: string;
    lastMessage?: string;
    lastMessageAt?: string;
    createdAt?: string;
    updatedAt?: string;
    unreadByUser?: number;
}

export interface SupportWebSocketTicket {
    ticket: string;
    expiresInMillis: number;
}

export interface SupportSession extends SupportSessionCustomer {
    userId?: number;
    assignedAdminId?: number;
    username?: string;
    unreadByAdmin?: number;
}

export interface SupportAdminSessionPage {
    items: SupportSession[];
    total: number;
    page: number;
    size: number;
    totalPages: number;
    hasNext?: boolean;
    hasPrevious?: boolean;
}

export interface SupportAdminSummary {
    totalSessions: number;
    openSessions: number;
    closedSessions: number;
    unreadSessions: number;
    unreadMessages: number;
    unassignedOpenSessions: number;
    myOpenSessions: number;
    staleOpenSessions: number;
    staleMinutes: number;
    responseScore: number;
    checkedAt?: string;
}

export interface SupportMessageCustomer {
    id: number;
    sessionId: number;
    senderRole: string;
    content: string;
    isReadByUser?: boolean;
    createdAt?: string;
}

export interface SupportMessage extends SupportMessageCustomer {
    isReadByAdmin?: boolean;
    senderName?: string;
}

export type LoyaltyTier = 'BRONZE' | 'SILVER' | 'GOLD' | 'PAW_VIP';

export type LoyaltyLedgerEventType = 'ORDER_EARN' | 'ORDER_CLAWBACK' | 'REDEEM_COUPON' | 'ADMIN_ADJUST' | string;

export interface LoyaltyRewardOption {
    code: string;
    pointsCost: number;
    reductionAmount: number;
    thresholdAmount: number;
    validDays: number;
}

export interface LoyaltyLedgerEntry {
    id: number;
    deltaPoints: number;
    balanceAfter: number;
    eventType: LoyaltyLedgerEventType;
    referenceType?: string | null;
    referenceId?: number | null;
    description?: string | null;
    createdAt: string;
}

export interface LoyaltyLedgerPage {
    items: LoyaltyLedgerEntry[];
    page: number;
    size: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
}

export interface LoyaltySummary {
    pointsBalance: number;
    lifetimePoints: number;
    lifetimeSpend: number;
    tier: LoyaltyTier;
    tierMultiplier: number;
    nextTier: LoyaltyTier | null;
    spendToNextTier: number;
    rewardCatalog: LoyaltyRewardOption[];
    recentLedger: LoyaltyLedgerEntry[];
}

export interface LoyaltyRedeemResponse {
    pointsBalance: number;
    coupon: Coupon;
    userCoupon: UserCoupon;
}

export interface AdminLoyaltySummary {
    totalAccounts: number;
    tierCounts: Record<LoyaltyTier | string, number>;
    activePointsTotal: number;
    lifetimePointsTotal: number;
    lifetimeIssuedPoints: number;
    lifetimeRedeemedPoints: number;
    lifetimeSpendTotal: number;
}

export interface AdminLoyaltyAccountItem {
    userId: number;
    username: string;
    email?: string | null;
    phone?: string | null;
    userStatus?: string | null;
    pointsBalance: number;
    lifetimePoints: number;
    lifetimeSpend: number;
    tier: LoyaltyTier;
    tierMultiplier: number;
    updatedAt?: string | null;
}

export interface AdminLoyaltyAccountPage {
    items: AdminLoyaltyAccountItem[];
    page: number;
    size: number;
    total: number;
    totalPages: number;
}

export interface AdminUserLoyaltyAccount {
    userId: number;
    pointsBalance: number;
    lifetimePoints: number;
    lifetimeSpend: number;
    tier: LoyaltyTier;
    tierMultiplier: number;
    nextTier: LoyaltyTier | null;
    spendToNextTier: number;
    updatedAt?: string | null;
}

export interface AdminLoyaltyLedgerEntry extends LoyaltyLedgerEntry {
    userId?: number;
    referenceKey?: string | null;
    spendDelta?: number | null;
}

export interface AdminUserLoyaltyLedgerPage {
    items: AdminLoyaltyLedgerEntry[];
    page: number;
    size: number;
    total: number;
    totalPages: number;
}

export interface AdminUserLoyaltyResponse {
    user: {
        id: number;
        username: string;
        email?: string | null;
        phone?: string | null;
        status?: string | null;
    };
    account: AdminUserLoyaltyAccount;
    ledger: AdminUserLoyaltyLedgerPage;
}

export interface AdminLoyaltyAdjustRequest {
    pointsDelta: number;
    reason: string;
    idempotencyKey?: string;
}

export interface AdminLoyaltyAdjustResponse {
    account: AdminUserLoyaltyAccount;
    ledgerEntry: AdminLoyaltyLedgerEntry;
    idempotentReplay: boolean;
}

export interface AdminBatchShipTemplateMetadata {
    sampleFallback: boolean;
    rowCount: number;
}

export interface AdminEmailDeliveryItem {
    id: number;
    templateType: string;
    recipientEmail: string;
    subject: string;
    status: 'PENDING_RETRY' | 'RETRYING' | 'FAILED' | 'SENT' | string;
    attemptCount: number;
    maxAttempts: number;
    nextRetryAt?: string | null;
    referenceType?: string | null;
    referenceId?: string | null;
    lastError?: string | null;
    hasHtml?: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface AdminEmailDeliveryDetail extends AdminEmailDeliveryItem {
    hasText?: boolean;
    bodyTextLength?: number;
    bodyHtmlLength?: number;
    bodyTruncated?: boolean;
    bodyText?: string | null;
    bodyHtml?: string | null;
}

export interface AdminEmailDeliverySummary {
    total: number;
    pendingRetry: number;
    retrying?: number;
    failed: number;
    sent: number;
}

export interface AdminEmailDeliveryPage {
    items: AdminEmailDeliveryItem[];
    page: number;
    size: number;
    total: number;
    totalPages: number;
    summary: AdminEmailDeliverySummary;
}

export interface AdminEmailDeliveryReplayResponse extends AdminEmailDeliveryItem {
    replayed: boolean;
    delivery: AdminEmailDeliveryItem;
}

export interface AdminEmailDeliveryBatchReplayItemResult {
    id: number;
    outcome: 'REPLAYED' | 'SKIPPED' | 'FAILED' | string;
    status: string;
    attemptCount?: number;
    message?: string;
}

export interface AdminEmailDeliveryBatchReplayResponse {
    requested: number;
    replayed: number;
    skipped: number;
    failed: number;
    results: AdminEmailDeliveryBatchReplayItemResult[];
}

export interface AdminEmailDeliveryPurgeResponse {
    deleted: number;
    olderThanDays: number;
    status?: 'SENT' | 'FAILED' | string | null;
}

export interface AdminReviewBatchStatusResponse {
    status: string;
    updatedCount: number;
    requestedCount: number;
}

export interface AdminCsvExportResult {
    rowCount: number;
    truncated: boolean;
}

export interface ClaimableGuestOrderSummary {
    id: number;
    orderNo: string;
    status: string;
    totalAmount: number;
    refundedAmount?: number | null;
    createdAt: string;
    itemCount: number;
    eligibleForLoyalty: boolean;
    estimatedPoints: number;
}

export interface ClaimableGuestOrdersResponse {
    count: number;
    totalEligibleSpend: number;
    estimatedLoyaltyPoints: number;
    orders: ClaimableGuestOrderSummary[];
}

export interface GuestOrderClaimRequest {
    orderNo?: string;
    claimAll?: boolean;
}

export interface GuestOrderClaimResponse {
    claimedCount: number;
    claimedOrderNos: string[];
    totalPointsAwarded: number;
    newPointsBalance: number;
    tier: LoyaltyTier | string;
}

export type InventoryVelocityRiskTier = 'OUT_OF_STOCK' | 'CRITICAL' | 'LOW' | 'HEALTHY' | 'OVERSTOCK';

export interface InventoryVelocityForecastSummary {
    outOfStockCount: number;
    criticalCount: number;
    lowCount: number;
    healthyCount: number;
    overstockCount: number;
    totalRecommendedUnits: number;
    totalRecommendedCostEstimate: number;
}

export interface InventoryVelocityForecastItem {
    productId: number;
    productName: string;
    brand: string;
    categoryId: number | null;
    categoryName: string;
    price: number;
    stock: number;
    status: string;
    unitsSoldWindow: number;
    dailyVelocity: number;
    daysOfSupply: number | null;
    activeStockAlerts: number;
    riskTier: InventoryVelocityRiskTier | string;
    recommendedReorderQty: number;
    estimatedRestockValue: number;
}

export interface InventoryVelocityForecastResponse {
    windowDays: number;
    targetCoverDays: number;
    summary: InventoryVelocityForecastSummary;
    content: InventoryVelocityForecastItem[];
    totalElements: number;
    totalPages: number;
    page: number;
    size: number;
}

export interface AdminInventoryVelocityForecastCsvExportResult extends AdminInventoryLedgerCsvExportResult {
    total?: number | null;
    returned?: number | null;
    limit?: number | null;
}

export interface ReturnReasonAnalyticsItem {
    reason: string;
    count: number;
    sharePct: number;
    refundedAmount: number;
}

export interface TopReturnedProductItem {
    productId: number;
    productName: string;
    brand: string;
    categoryName: string;
    returnedUnits: number;
    soldUnits: number;
    returnRatePct: number;
    refundedValue: number;
}

export interface ReturnAnalyticsDateRange {
    startDate: string;
    endDate: string;
    days?: number;
}

export interface ReturnAnalyticsResponse {
    rangeDays: number;
    dateRange: ReturnAnalyticsDateRange;
    totalOrders: number;
    returnRequestedCount: number;
    returnApprovedCount: number;
    returnRejectedCount: number;
    completedReturnCount: number;
    returnRatePct: number;
    totalRefundedAmount: number;
    avgHoursToApprove: number | null;
    avgHoursToRefund: number | null;
    topReasons: ReturnReasonAnalyticsItem[];
    topReturnedProducts: TopReturnedProductItem[];
}

export type CustomerRfmSegmentName = 'CHAMPIONS' | 'LOYAL' | 'AT_RISK' | 'NEW_CUSTOMERS' | 'HIBERNATING';

export interface CustomerRfmSegmentSummary {
    segment: CustomerRfmSegmentName | string;
    userCount: number;
    sharePct: number;
    totalNetSpend: number;
    avgOrderValue: number;
    avgOrders: number;
}

export interface CustomerRfmCustomerItem {
    userId: number;
    username: string;
    email: string;
    tier: LoyaltyTier | string;
    pointsBalance: number;
    orderCount: number;
    netSpend: number;
    lastOrderAt: string | null;
    daysSinceLastOrder: number;
    segment: CustomerRfmSegmentName | string;
}

export interface CustomerSegmentsResponse {
    windowDays: number;
    totalCustomers: number;
    segments: CustomerRfmSegmentSummary[];
    customers: CustomerRfmCustomerItem[];
}

export interface AdminBrandSummary {
    totalBrands: number;
    activeBrands: number;
    inactiveBrands: number;
    brandsWithProducts: number;
}

export interface AdminCategorySummary {
    totalCategories: number;
    rootCategories: number;
    childCategories: number;
    maxDepth: number;
    categoriesWithProducts: number;
}

export interface AdminRolePermissionRegistry {
    pagePermissions: string[];
    actionPermissions: string[];
    allPermissions: string[];
    superAdminOnlyPermissions: string[];
}
