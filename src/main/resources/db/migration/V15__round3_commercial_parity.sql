-- Round 3 commercial parity migration:
-- 1. orders: return_rejection_reason VARCHAR(500) NULL
-- 2. coupons: widen name to VARCHAR(120) NOT NULL to match Coupon @Size(max=120) & runtime config
-- 3. saved_cart_items table for server-persisted Save-for-Later with cross-device sync
-- Idempotent for both fresh and existing MySQL databases.

-- 1. orders.return_rejection_reason
SET @shoptest_orders_return_rejection_reason_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'return_rejection_reason'
);
SET @shoptest_orders_return_rejection_reason_ddl := IF(
    @shoptest_orders_return_rejection_reason_exists = 0,
    'ALTER TABLE orders ADD COLUMN return_rejection_reason VARCHAR(500) NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_return_rejection_reason_stmt FROM @shoptest_orders_return_rejection_reason_ddl;
EXECUTE shoptest_orders_return_rejection_reason_stmt;
DEALLOCATE PREPARE shoptest_orders_return_rejection_reason_stmt;

-- 2. coupons.name VARCHAR(120) NOT NULL
SET @shoptest_coupons_name_needs_widen := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND column_name = 'name'
      AND COALESCE(character_maximum_length, 0) < 120
);
SET @shoptest_coupons_name_ddl := IF(
    @shoptest_coupons_name_needs_widen > 0,
    'ALTER TABLE coupons MODIFY COLUMN name VARCHAR(120) NOT NULL',
    'SELECT 1'
);
PREPARE shoptest_coupons_name_stmt FROM @shoptest_coupons_name_ddl;
EXECUTE shoptest_coupons_name_stmt;
DEALLOCATE PREPARE shoptest_coupons_name_stmt;

-- 3. saved_cart_items table
CREATE TABLE IF NOT EXISTS saved_cart_items (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    quantity INT NOT NULL DEFAULT 1,
    selected_specs TEXT NULL,
    selected_specs_hash VARCHAR(64) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_saved_cart_user_product_specs (user_id, product_id, selected_specs_hash),
    INDEX idx_saved_cart_user_updated (user_id, updated_at),
    CONSTRAINT fk_saved_cart_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_saved_cart_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
