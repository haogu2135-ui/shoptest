-- Round 2 commercial completeness migration:
-- 1. orders: return_image_urls, refunded_amount, Mexico SAT CFDI/RFC invoice fields, idx_orders_status_shipped_at
-- 2. order_items: returned_quantity
-- 3. payments: refunded_amount
-- 4. products: average_rating, review_count, positive_rate + backfill + rating/review indexes
-- 5. reviews: updated_at
-- 6. coupons: applicable_scope, applicable_category_ids, applicable_product_ids, max_claims_per_user
-- 7. user_coupons: non-unique idx_user_coupons_user_coupon before dropping uk_user_coupon
-- 8. stock_alerts table
-- Idempotent for both fresh and existing MySQL databases.

-- 1. orders columns and auto-complete index
SET @shoptest_orders_return_image_urls_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'return_image_urls'
);
SET @shoptest_orders_return_image_urls_ddl := IF(
    @shoptest_orders_return_image_urls_exists = 0,
    'ALTER TABLE orders ADD COLUMN return_image_urls TEXT NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_return_image_urls_stmt FROM @shoptest_orders_return_image_urls_ddl;
EXECUTE shoptest_orders_return_image_urls_stmt;
DEALLOCATE PREPARE shoptest_orders_return_image_urls_stmt;

SET @shoptest_orders_refunded_amount_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'refunded_amount'
);
SET @shoptest_orders_refunded_amount_ddl := IF(
    @shoptest_orders_refunded_amount_exists = 0,
    'ALTER TABLE orders ADD COLUMN refunded_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00',
    'SELECT 1'
);
PREPARE shoptest_orders_refunded_amount_stmt FROM @shoptest_orders_refunded_amount_ddl;
EXECUTE shoptest_orders_refunded_amount_stmt;
DEALLOCATE PREPARE shoptest_orders_refunded_amount_stmt;

SET @shoptest_orders_invoice_requested_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'invoice_requested'
);
SET @shoptest_orders_invoice_requested_ddl := IF(
    @shoptest_orders_invoice_requested_exists = 0,
    'ALTER TABLE orders ADD COLUMN invoice_requested BOOLEAN NOT NULL DEFAULT FALSE',
    'SELECT 1'
);
PREPARE shoptest_orders_invoice_requested_stmt FROM @shoptest_orders_invoice_requested_ddl;
EXECUTE shoptest_orders_invoice_requested_stmt;
DEALLOCATE PREPARE shoptest_orders_invoice_requested_stmt;

SET @shoptest_orders_tax_rfc_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'tax_rfc'
);
SET @shoptest_orders_tax_rfc_ddl := IF(
    @shoptest_orders_tax_rfc_exists = 0,
    'ALTER TABLE orders ADD COLUMN tax_rfc VARCHAR(13) NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_tax_rfc_stmt FROM @shoptest_orders_tax_rfc_ddl;
EXECUTE shoptest_orders_tax_rfc_stmt;
DEALLOCATE PREPARE shoptest_orders_tax_rfc_stmt;

SET @shoptest_orders_tax_legal_name_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'tax_legal_name'
);
SET @shoptest_orders_tax_legal_name_ddl := IF(
    @shoptest_orders_tax_legal_name_exists = 0,
    'ALTER TABLE orders ADD COLUMN tax_legal_name VARCHAR(200) NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_tax_legal_name_stmt FROM @shoptest_orders_tax_legal_name_ddl;
EXECUTE shoptest_orders_tax_legal_name_stmt;
DEALLOCATE PREPARE shoptest_orders_tax_legal_name_stmt;

SET @shoptest_orders_tax_cfdi_use_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'tax_cfdi_use'
);
SET @shoptest_orders_tax_cfdi_use_ddl := IF(
    @shoptest_orders_tax_cfdi_use_exists = 0,
    'ALTER TABLE orders ADD COLUMN tax_cfdi_use VARCHAR(10) NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_tax_cfdi_use_stmt FROM @shoptest_orders_tax_cfdi_use_ddl;
EXECUTE shoptest_orders_tax_cfdi_use_stmt;
DEALLOCATE PREPARE shoptest_orders_tax_cfdi_use_stmt;

SET @shoptest_orders_tax_postal_code_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'tax_postal_code'
);
SET @shoptest_orders_tax_postal_code_ddl := IF(
    @shoptest_orders_tax_postal_code_exists = 0,
    'ALTER TABLE orders ADD COLUMN tax_postal_code VARCHAR(10) NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_tax_postal_code_stmt FROM @shoptest_orders_tax_postal_code_ddl;
EXECUTE shoptest_orders_tax_postal_code_stmt;
DEALLOCATE PREPARE shoptest_orders_tax_postal_code_stmt;

SET @shoptest_orders_tax_regime_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'tax_regime'
);
SET @shoptest_orders_tax_regime_ddl := IF(
    @shoptest_orders_tax_regime_exists = 0,
    'ALTER TABLE orders ADD COLUMN tax_regime VARCHAR(10) NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_tax_regime_stmt FROM @shoptest_orders_tax_regime_ddl;
EXECUTE shoptest_orders_tax_regime_stmt;
DEALLOCATE PREPARE shoptest_orders_tax_regime_stmt;

SET @shoptest_orders_status_shipped_at_idx_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND index_name = 'idx_orders_status_shipped_at'
);
SET @shoptest_orders_status_shipped_at_idx_ddl := IF(
    @shoptest_orders_status_shipped_at_idx_exists = 0,
    'ALTER TABLE orders ADD INDEX idx_orders_status_shipped_at (status, shipped_at, id)',
    'SELECT 1'
);
PREPARE shoptest_orders_status_shipped_at_idx_stmt FROM @shoptest_orders_status_shipped_at_idx_ddl;
EXECUTE shoptest_orders_status_shipped_at_idx_stmt;
DEALLOCATE PREPARE shoptest_orders_status_shipped_at_idx_stmt;

-- 2. order_items.returned_quantity
SET @shoptest_order_items_returned_quantity_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'order_items'
      AND column_name = 'returned_quantity'
);
SET @shoptest_order_items_returned_quantity_ddl := IF(
    @shoptest_order_items_returned_quantity_exists = 0,
    'ALTER TABLE order_items ADD COLUMN returned_quantity INT NOT NULL DEFAULT 0',
    'SELECT 1'
);
PREPARE shoptest_order_items_returned_quantity_stmt FROM @shoptest_order_items_returned_quantity_ddl;
EXECUTE shoptest_order_items_returned_quantity_stmt;
DEALLOCATE PREPARE shoptest_order_items_returned_quantity_stmt;

-- 3. payments.refunded_amount
SET @shoptest_payments_refunded_amount_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'payments'
      AND column_name = 'refunded_amount'
);
SET @shoptest_payments_refunded_amount_ddl := IF(
    @shoptest_payments_refunded_amount_exists = 0,
    'ALTER TABLE payments ADD COLUMN refunded_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00',
    'SELECT 1'
);
PREPARE shoptest_payments_refunded_amount_stmt FROM @shoptest_payments_refunded_amount_ddl;
EXECUTE shoptest_payments_refunded_amount_stmt;
DEALLOCATE PREPARE shoptest_payments_refunded_amount_stmt;

-- 4. products rating denormalization columns + backfill + indexes
SET @shoptest_products_average_rating_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'products'
      AND column_name = 'average_rating'
);
SET @shoptest_products_average_rating_ddl := IF(
    @shoptest_products_average_rating_exists = 0,
    'ALTER TABLE products ADD COLUMN average_rating DECIMAL(3,2) NOT NULL DEFAULT 0.00',
    'SELECT 1'
);
PREPARE shoptest_products_average_rating_stmt FROM @shoptest_products_average_rating_ddl;
EXECUTE shoptest_products_average_rating_stmt;
DEALLOCATE PREPARE shoptest_products_average_rating_stmt;

SET @shoptest_products_review_count_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'products'
      AND column_name = 'review_count'
);
SET @shoptest_products_review_count_ddl := IF(
    @shoptest_products_review_count_exists = 0,
    'ALTER TABLE products ADD COLUMN review_count INT NOT NULL DEFAULT 0',
    'SELECT 1'
);
PREPARE shoptest_products_review_count_stmt FROM @shoptest_products_review_count_ddl;
EXECUTE shoptest_products_review_count_stmt;
DEALLOCATE PREPARE shoptest_products_review_count_stmt;

SET @shoptest_products_positive_rate_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'products'
      AND column_name = 'positive_rate'
);
SET @shoptest_products_positive_rate_ddl := IF(
    @shoptest_products_positive_rate_exists = 0,
    'ALTER TABLE products ADD COLUMN positive_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00',
    'SELECT 1'
);
PREPARE shoptest_products_positive_rate_stmt FROM @shoptest_products_positive_rate_ddl;
EXECUTE shoptest_products_positive_rate_stmt;
DEALLOCATE PREPARE shoptest_products_positive_rate_stmt;

UPDATE products p
LEFT JOIN (
    SELECT
        product_id,
        ROUND(AVG(rating), 2) AS avg_rating,
        COUNT(*) AS cnt,
        ROUND(SUM(CASE WHEN rating >= 4 THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 2) AS pos_rate
    FROM reviews
    WHERE status = 'APPROVED'
    GROUP BY product_id
) r ON r.product_id = p.id
SET p.average_rating = COALESCE(r.avg_rating, 0.00),
    p.review_count = COALESCE(r.cnt, 0),
    p.positive_rate = COALESCE(r.pos_rate, 0.00);

SET @shoptest_products_status_avg_rating_idx_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'products'
      AND index_name = 'idx_products_status_avg_rating'
);
SET @shoptest_products_status_avg_rating_idx_ddl := IF(
    @shoptest_products_status_avg_rating_idx_exists = 0,
    'ALTER TABLE products ADD INDEX idx_products_status_avg_rating (status, average_rating, review_count, id)',
    'SELECT 1'
);
PREPARE shoptest_products_status_avg_rating_idx_stmt FROM @shoptest_products_status_avg_rating_idx_ddl;
EXECUTE shoptest_products_status_avg_rating_idx_stmt;
DEALLOCATE PREPARE shoptest_products_status_avg_rating_idx_stmt;

SET @shoptest_products_status_review_count_idx_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'products'
      AND index_name = 'idx_products_status_review_count'
);
SET @shoptest_products_status_review_count_idx_ddl := IF(
    @shoptest_products_status_review_count_idx_exists = 0,
    'ALTER TABLE products ADD INDEX idx_products_status_review_count (status, review_count, average_rating, id)',
    'SELECT 1'
);
PREPARE shoptest_products_status_review_count_idx_stmt FROM @shoptest_products_status_review_count_idx_ddl;
EXECUTE shoptest_products_status_review_count_idx_stmt;
DEALLOCATE PREPARE shoptest_products_status_review_count_idx_stmt;

-- 5. reviews.updated_at
SET @shoptest_reviews_updated_at_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'reviews'
      AND column_name = 'updated_at'
);
SET @shoptest_reviews_updated_at_ddl := IF(
    @shoptest_reviews_updated_at_exists = 0,
    'ALTER TABLE reviews ADD COLUMN updated_at TIMESTAMP NULL',
    'SELECT 1'
);
PREPARE shoptest_reviews_updated_at_stmt FROM @shoptest_reviews_updated_at_ddl;
EXECUTE shoptest_reviews_updated_at_stmt;
DEALLOCATE PREPARE shoptest_reviews_updated_at_stmt;

-- 6. coupons scoping and per-user claim limit
SET @shoptest_coupons_applicable_scope_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND column_name = 'applicable_scope'
);
SET @shoptest_coupons_applicable_scope_ddl := IF(
    @shoptest_coupons_applicable_scope_exists = 0,
    'ALTER TABLE coupons ADD COLUMN applicable_scope VARCHAR(20) NOT NULL DEFAULT ''ALL''',
    'SELECT 1'
);
PREPARE shoptest_coupons_applicable_scope_stmt FROM @shoptest_coupons_applicable_scope_ddl;
EXECUTE shoptest_coupons_applicable_scope_stmt;
DEALLOCATE PREPARE shoptest_coupons_applicable_scope_stmt;

SET @shoptest_coupons_applicable_category_ids_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND column_name = 'applicable_category_ids'
);
SET @shoptest_coupons_applicable_category_ids_ddl := IF(
    @shoptest_coupons_applicable_category_ids_exists = 0,
    'ALTER TABLE coupons ADD COLUMN applicable_category_ids TEXT NULL',
    'SELECT 1'
);
PREPARE shoptest_coupons_applicable_category_ids_stmt FROM @shoptest_coupons_applicable_category_ids_ddl;
EXECUTE shoptest_coupons_applicable_category_ids_stmt;
DEALLOCATE PREPARE shoptest_coupons_applicable_category_ids_stmt;

SET @shoptest_coupons_applicable_product_ids_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND column_name = 'applicable_product_ids'
);
SET @shoptest_coupons_applicable_product_ids_ddl := IF(
    @shoptest_coupons_applicable_product_ids_exists = 0,
    'ALTER TABLE coupons ADD COLUMN applicable_product_ids TEXT NULL',
    'SELECT 1'
);
PREPARE shoptest_coupons_applicable_product_ids_stmt FROM @shoptest_coupons_applicable_product_ids_ddl;
EXECUTE shoptest_coupons_applicable_product_ids_stmt;
DEALLOCATE PREPARE shoptest_coupons_applicable_product_ids_stmt;

SET @shoptest_coupons_max_claims_per_user_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND column_name = 'max_claims_per_user'
);
SET @shoptest_coupons_max_claims_per_user_ddl := IF(
    @shoptest_coupons_max_claims_per_user_exists = 0,
    'ALTER TABLE coupons ADD COLUMN max_claims_per_user INT NOT NULL DEFAULT 1',
    'SELECT 1'
);
PREPARE shoptest_coupons_max_claims_per_user_stmt FROM @shoptest_coupons_max_claims_per_user_ddl;
EXECUTE shoptest_coupons_max_claims_per_user_stmt;
DEALLOCATE PREPARE shoptest_coupons_max_claims_per_user_stmt;

-- 7. user_coupons: create non-unique (user_id, coupon_id) index BEFORE dropping uk_user_coupon
SET @shoptest_user_coupons_user_coupon_idx_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'user_coupons'
      AND index_name = 'idx_user_coupons_user_coupon'
);
SET @shoptest_user_coupons_user_coupon_idx_ddl := IF(
    @shoptest_user_coupons_user_coupon_idx_exists = 0,
    'ALTER TABLE user_coupons ADD INDEX idx_user_coupons_user_coupon (user_id, coupon_id)',
    'SELECT 1'
);
PREPARE shoptest_user_coupons_user_coupon_idx_stmt FROM @shoptest_user_coupons_user_coupon_idx_ddl;
EXECUTE shoptest_user_coupons_user_coupon_idx_stmt;
DEALLOCATE PREPARE shoptest_user_coupons_user_coupon_idx_stmt;

SET @shoptest_user_coupons_uk_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'user_coupons'
      AND index_name = 'uk_user_coupon'
);
SET @shoptest_user_coupons_uk_ddl := IF(
    @shoptest_user_coupons_uk_exists > 0,
    'ALTER TABLE user_coupons DROP INDEX uk_user_coupon',
    'SELECT 1'
);
PREPARE shoptest_user_coupons_uk_stmt FROM @shoptest_user_coupons_uk_ddl;
EXECUTE shoptest_user_coupons_uk_stmt;
DEALLOCATE PREPARE shoptest_user_coupons_uk_stmt;

-- 8. stock_alerts table
CREATE TABLE IF NOT EXISTS stock_alerts (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    email VARCHAR(160) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notified_at TIMESTAMP NULL,
    UNIQUE KEY uk_stock_alerts_user_product (user_id, product_id),
    INDEX idx_stock_alerts_product_status (product_id, status),
    CONSTRAINT fk_stock_alerts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_stock_alerts_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
