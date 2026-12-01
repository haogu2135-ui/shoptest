-- Round 5 commercial integrity, multi-step loyalty clawback, and analytics index migration:
-- 1. Add order_items.restocked_quantity to prevent double-restocking across partial/full refunds
-- 2. Add orders composite index (created_at, status, coupon_id) for date-bounded coupon ROI queries
-- 3. Evolve loyalty_ledger for multi-step partial refund clawbacks and exact qualifying-spend tracking
-- Safe and idempotent for both fresh and existing MySQL databases.

-- 1. order_items.restocked_quantity
SET @shoptest_order_items_restocked_qty_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'order_items'
      AND column_name = 'restocked_quantity'
);
SET @shoptest_order_items_restocked_qty_ddl := IF(
    @shoptest_order_items_restocked_qty_exists = 0,
    'ALTER TABLE order_items ADD COLUMN restocked_quantity INT NOT NULL DEFAULT 0',
    'SELECT 1'
);
PREPARE shoptest_order_items_restocked_qty_stmt FROM @shoptest_order_items_restocked_qty_ddl;
EXECUTE shoptest_order_items_restocked_qty_stmt;
DEALLOCATE PREPARE shoptest_order_items_restocked_qty_stmt;

-- 2. orders(created_at, status, coupon_id) index for date-window coupon ROI analytics
SET @shoptest_orders_created_status_coupon_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND index_name = 'idx_orders_created_status_coupon'
);
SET @shoptest_orders_created_status_coupon_ddl := IF(
    @shoptest_orders_created_status_coupon_exists = 0,
    'ALTER TABLE orders ADD INDEX idx_orders_created_status_coupon (created_at, status, coupon_id)',
    'SELECT 1'
);
PREPARE shoptest_orders_created_status_coupon_stmt FROM @shoptest_orders_created_status_coupon_ddl;
EXECUTE shoptest_orders_created_status_coupon_stmt;
DEALLOCATE PREPARE shoptest_orders_created_status_coupon_stmt;

-- 3. loyalty_ledger multi-step clawback & qualifying spend delta columns
SET @shoptest_loyalty_ledger_ref_key_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'loyalty_ledger'
      AND column_name = 'reference_key'
);
SET @shoptest_loyalty_ledger_ref_key_ddl := IF(
    @shoptest_loyalty_ledger_ref_key_exists = 0,
    'ALTER TABLE loyalty_ledger ADD COLUMN reference_key VARCHAR(120) NULL',
    'SELECT 1'
);
PREPARE shoptest_loyalty_ledger_ref_key_stmt FROM @shoptest_loyalty_ledger_ref_key_ddl;
EXECUTE shoptest_loyalty_ledger_ref_key_stmt;
DEALLOCATE PREPARE shoptest_loyalty_ledger_ref_key_stmt;

SET @shoptest_loyalty_ledger_spend_delta_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'loyalty_ledger'
      AND column_name = 'spend_delta'
);
SET @shoptest_loyalty_ledger_spend_delta_ddl := IF(
    @shoptest_loyalty_ledger_spend_delta_exists = 0,
    'ALTER TABLE loyalty_ledger ADD COLUMN spend_delta DECIMAL(12,2) NULL',
    'SELECT 1'
);
PREPARE shoptest_loyalty_ledger_spend_delta_stmt FROM @shoptest_loyalty_ledger_spend_delta_ddl;
EXECUTE shoptest_loyalty_ledger_spend_delta_stmt;
DEALLOCATE PREPARE shoptest_loyalty_ledger_spend_delta_stmt;

-- Backfill reference_key on existing rows before creating the unique index
UPDATE loyalty_ledger
SET reference_key = CONCAT(reference_type, ':', reference_id)
WHERE reference_key IS NULL
  AND reference_type IS NOT NULL
  AND reference_id IS NOT NULL;

-- Preserve non-unique lookup index on (event_type, reference_type, reference_id)
SET @shoptest_loyalty_ledger_event_ref_idx_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'loyalty_ledger'
      AND index_name = 'idx_loyalty_ledger_event_ref'
);
SET @shoptest_loyalty_ledger_event_ref_idx_ddl := IF(
    @shoptest_loyalty_ledger_event_ref_idx_exists = 0,
    'ALTER TABLE loyalty_ledger ADD INDEX idx_loyalty_ledger_event_ref (event_type, reference_type, reference_id)',
    'SELECT 1'
);
PREPARE shoptest_loyalty_ledger_event_ref_idx_stmt FROM @shoptest_loyalty_ledger_event_ref_idx_ddl;
EXECUTE shoptest_loyalty_ledger_event_ref_idx_stmt;
DEALLOCATE PREPARE shoptest_loyalty_ledger_event_ref_idx_stmt;

-- Add unique index on (event_type, reference_key) for idempotent per-order earn and per-step clawbacks/adjustments
SET @shoptest_loyalty_ledger_event_ref_key_uk_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'loyalty_ledger'
      AND index_name = 'uk_loyalty_event_ref_key'
);
SET @shoptest_loyalty_ledger_event_ref_key_uk_ddl := IF(
    @shoptest_loyalty_ledger_event_ref_key_uk_exists = 0,
    'ALTER TABLE loyalty_ledger ADD UNIQUE INDEX uk_loyalty_event_ref_key (event_type, reference_key)',
    'SELECT 1'
);
PREPARE shoptest_loyalty_ledger_event_ref_key_uk_stmt FROM @shoptest_loyalty_ledger_event_ref_key_uk_ddl;
EXECUTE shoptest_loyalty_ledger_event_ref_key_uk_stmt;
DEALLOCATE PREPARE shoptest_loyalty_ledger_event_ref_key_uk_stmt;

-- Drop old uk_loyalty_event_ref so ORDER_CLAWBACK supports multiple steps per order
SET @shoptest_loyalty_ledger_old_uk_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'loyalty_ledger'
      AND index_name = 'uk_loyalty_event_ref'
);
SET @shoptest_loyalty_ledger_old_uk_ddl := IF(
    @shoptest_loyalty_ledger_old_uk_exists > 0,
    'ALTER TABLE loyalty_ledger DROP INDEX uk_loyalty_event_ref',
    'SELECT 1'
);
PREPARE shoptest_loyalty_ledger_old_uk_stmt FROM @shoptest_loyalty_ledger_old_uk_ddl;
EXECUTE shoptest_loyalty_ledger_old_uk_stmt;
DEALLOCATE PREPARE shoptest_loyalty_ledger_old_uk_stmt;
