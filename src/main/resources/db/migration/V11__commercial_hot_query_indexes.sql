-- Idempotent hot composite indexes for storefront review queries/sorting
-- and payment webhook / status lookups.

SET @shoptest_reviews_product_status_created_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'reviews'
      AND index_name = 'idx_reviews_product_status_created'
);
SET @shoptest_reviews_product_status_created_ddl := IF(
    @shoptest_reviews_product_status_created_exists = 0,
    'ALTER TABLE reviews ADD INDEX idx_reviews_product_status_created (product_id, status, created_at, id)',
    'SELECT 1'
);
PREPARE shoptest_reviews_product_status_created_stmt FROM @shoptest_reviews_product_status_created_ddl;
EXECUTE shoptest_reviews_product_status_created_stmt;
DEALLOCATE PREPARE shoptest_reviews_product_status_created_stmt;

SET @shoptest_reviews_product_status_rating_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'reviews'
      AND index_name = 'idx_reviews_product_status_rating'
);
SET @shoptest_reviews_product_status_rating_ddl := IF(
    @shoptest_reviews_product_status_rating_exists = 0,
    'ALTER TABLE reviews ADD INDEX idx_reviews_product_status_rating (product_id, status, rating)',
    'SELECT 1'
);
PREPARE shoptest_reviews_product_status_rating_stmt FROM @shoptest_reviews_product_status_rating_ddl;
EXECUTE shoptest_reviews_product_status_rating_stmt;
DEALLOCATE PREPARE shoptest_reviews_product_status_rating_stmt;

SET @shoptest_payments_provider_reference_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'payments'
      AND index_name = 'idx_payments_provider_reference'
);
SET @shoptest_payments_provider_reference_ddl := IF(
    @shoptest_payments_provider_reference_exists = 0,
    'ALTER TABLE payments ADD INDEX idx_payments_provider_reference (provider_reference)',
    'SELECT 1'
);
PREPARE shoptest_payments_provider_reference_stmt FROM @shoptest_payments_provider_reference_ddl;
EXECUTE shoptest_payments_provider_reference_stmt;
DEALLOCATE PREPARE shoptest_payments_provider_reference_stmt;

SET @shoptest_payments_order_status_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'payments'
      AND index_name = 'idx_payments_order_status'
);
SET @shoptest_payments_order_status_ddl := IF(
    @shoptest_payments_order_status_exists = 0,
    'ALTER TABLE payments ADD INDEX idx_payments_order_status (order_id, status, id)',
    'SELECT 1'
);
PREPARE shoptest_payments_order_status_stmt FROM @shoptest_payments_order_status_ddl;
EXECUTE shoptest_payments_order_status_stmt;
DEALLOCATE PREPARE shoptest_payments_order_status_stmt;

SET @shoptest_payments_status_refunded_at_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'payments'
      AND index_name = 'idx_payments_status_refunded_at'
);
SET @shoptest_payments_status_refunded_at_ddl := IF(
    @shoptest_payments_status_refunded_at_exists = 0,
    'ALTER TABLE payments ADD INDEX idx_payments_status_refunded_at (status, refunded_at)',
    'SELECT 1'
);
PREPARE shoptest_payments_status_refunded_at_stmt FROM @shoptest_payments_status_refunded_at_ddl;
EXECUTE shoptest_payments_status_refunded_at_stmt;
DEALLOCATE PREPARE shoptest_payments_status_refunded_at_stmt;
