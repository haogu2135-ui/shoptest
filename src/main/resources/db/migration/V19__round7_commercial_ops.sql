-- Round 7 commercial operations & performance migration:
-- 1. Add idx_stock_alerts_status_product on stock_alerts (status, product_id)
-- 2. Add idx_loyalty_accounts_tier_points on loyalty_accounts (tier, points_balance, lifetime_spend, user_id)
-- 3. Create order_internal_notes table for internal admin handoff notes & order timeline
-- 4. Create inventory_stock_ledger table for per-SKU stock movement audit trail
-- Safe and idempotent for both fresh and existing MySQL databases.

-- 1. stock_alerts(status, product_id) index for active back-in-stock demand summaries
SET @shoptest_stock_alerts_status_product_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'stock_alerts'
      AND index_name = 'idx_stock_alerts_status_product'
);
SET @shoptest_stock_alerts_status_product_ddl := IF(
    @shoptest_stock_alerts_status_product_exists = 0,
    'ALTER TABLE stock_alerts ADD INDEX idx_stock_alerts_status_product (status, product_id)',
    'SELECT 1'
);
PREPARE shoptest_stock_alerts_status_product_stmt FROM @shoptest_stock_alerts_status_product_ddl;
EXECUTE shoptest_stock_alerts_status_product_stmt;
DEALLOCATE PREPARE shoptest_stock_alerts_status_product_stmt;

-- 2. loyalty_accounts(tier, points_balance, lifetime_spend, user_id) index for admin loyalty directory & tier filters
SET @shoptest_loyalty_accounts_tier_points_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'loyalty_accounts'
      AND index_name = 'idx_loyalty_accounts_tier_points'
);
SET @shoptest_loyalty_accounts_tier_points_ddl := IF(
    @shoptest_loyalty_accounts_tier_points_exists = 0,
    'ALTER TABLE loyalty_accounts ADD INDEX idx_loyalty_accounts_tier_points (tier, points_balance, lifetime_spend, user_id)',
    'SELECT 1'
);
PREPARE shoptest_loyalty_accounts_tier_points_stmt FROM @shoptest_loyalty_accounts_tier_points_ddl;
EXECUTE shoptest_loyalty_accounts_tier_points_stmt;
DEALLOCATE PREPARE shoptest_loyalty_accounts_tier_points_stmt;

-- 3. order_internal_notes
CREATE TABLE IF NOT EXISTS order_internal_notes (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT NOT NULL,
    author_id BIGINT NULL,
    author_name VARCHAR(120) NOT NULL,
    content VARCHAR(1000) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_order_internal_notes_order_created (order_id, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. inventory_stock_ledger
CREATE TABLE IF NOT EXISTS inventory_stock_ledger (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    delta INT NOT NULL,
    stock_before INT NOT NULL,
    stock_after INT NOT NULL,
    reference_type VARCHAR(40) NULL,
    reference_id VARCHAR(80) NULL,
    actor_name VARCHAR(120) NULL,
    reason VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_inventory_stock_ledger_prod_created (product_id, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
