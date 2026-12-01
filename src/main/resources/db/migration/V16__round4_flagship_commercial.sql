-- Round 4 flagship commercial & operational migration:
-- 1. loyalty_accounts table for member points balance, lifetime points/spend, and tier
-- 2. loyalty_ledger table for idempotent earn/clawback/redemption audit trail
-- 3. Idempotent hot-query composite indexes for abandoned cart & coupon ROI analytics
-- Safe for both fresh and existing MySQL databases.

-- 1. loyalty_accounts
CREATE TABLE IF NOT EXISTS loyalty_accounts (
    user_id BIGINT PRIMARY KEY,
    points_balance INT NOT NULL DEFAULT 0,
    lifetime_points INT NOT NULL DEFAULT 0,
    lifetime_spend DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    tier VARCHAR(20) NOT NULL DEFAULT 'BRONZE',
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_loyalty_accounts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT ck_loyalty_accounts_points_balance CHECK (points_balance >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. loyalty_ledger
CREATE TABLE IF NOT EXISTS loyalty_ledger (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    delta_points INT NOT NULL,
    balance_after INT NOT NULL,
    event_type VARCHAR(30) NOT NULL,
    reference_type VARCHAR(30) NULL,
    reference_id BIGINT NULL,
    description VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_loyalty_event_ref (event_type, reference_type, reference_id),
    INDEX idx_loyalty_ledger_user_created (user_id, created_at, id),
    CONSTRAINT fk_loyalty_ledger_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Hot-query indexes (idempotent via information_schema.statistics)
SET @shoptest_cart_items_updated_user_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'cart_items'
      AND index_name = 'idx_cart_items_updated_user'
);
SET @shoptest_cart_items_updated_user_ddl := IF(
    @shoptest_cart_items_updated_user_exists = 0,
    'ALTER TABLE cart_items ADD INDEX idx_cart_items_updated_user (updated_at, user_id)',
    'SELECT 1'
);
PREPARE shoptest_cart_items_updated_user_stmt FROM @shoptest_cart_items_updated_user_ddl;
EXECUTE shoptest_cart_items_updated_user_stmt;
DEALLOCATE PREPARE shoptest_cart_items_updated_user_stmt;

SET @shoptest_user_coupons_claimed_coupon_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'user_coupons'
      AND index_name = 'idx_user_coupons_claimed_coupon'
);
SET @shoptest_user_coupons_claimed_coupon_ddl := IF(
    @shoptest_user_coupons_claimed_coupon_exists = 0,
    'ALTER TABLE user_coupons ADD INDEX idx_user_coupons_claimed_coupon (claimed_at, coupon_id)',
    'SELECT 1'
);
PREPARE shoptest_user_coupons_claimed_coupon_stmt FROM @shoptest_user_coupons_claimed_coupon_ddl;
EXECUTE shoptest_user_coupons_claimed_coupon_stmt;
DEALLOCATE PREPARE shoptest_user_coupons_claimed_coupon_stmt;

SET @shoptest_orders_coupon_created_status_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND index_name = 'idx_orders_coupon_created_status'
);
SET @shoptest_orders_coupon_created_status_ddl := IF(
    @shoptest_orders_coupon_created_status_exists = 0,
    'ALTER TABLE orders ADD INDEX idx_orders_coupon_created_status (coupon_id, created_at, status)',
    'SELECT 1'
);
PREPARE shoptest_orders_coupon_created_status_stmt FROM @shoptest_orders_coupon_created_status_ddl;
EXECUTE shoptest_orders_coupon_created_status_stmt;
DEALLOCATE PREPARE shoptest_orders_coupon_created_status_stmt;
