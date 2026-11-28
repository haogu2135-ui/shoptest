-- Commercial enhancements migration:
-- 1. reviews.helpful_count + review_helpful_votes (one vote per authenticated user per review)
-- 2. coupons.code (nullable unique promo code)
-- 3. orders.customer_note (optional customer delivery instructions, max 500 chars)
-- Idempotent for both fresh and existing MySQL databases.

SET @shoptest_reviews_helpful_count_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'reviews'
      AND column_name = 'helpful_count'
);
SET @shoptest_reviews_helpful_count_ddl := IF(
    @shoptest_reviews_helpful_count_exists = 0,
    'ALTER TABLE reviews ADD COLUMN helpful_count INT NOT NULL DEFAULT 0',
    'SELECT 1'
);
PREPARE shoptest_reviews_helpful_count_stmt FROM @shoptest_reviews_helpful_count_ddl;
EXECUTE shoptest_reviews_helpful_count_stmt;
DEALLOCATE PREPARE shoptest_reviews_helpful_count_stmt;

CREATE TABLE IF NOT EXISTS review_helpful_votes (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    review_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_review_helpful_votes_review_user (review_id, user_id),
    INDEX idx_review_helpful_votes_user (user_id),
    CONSTRAINT fk_review_helpful_votes_review FOREIGN KEY (review_id) REFERENCES reviews(id) ON DELETE CASCADE,
    CONSTRAINT fk_review_helpful_votes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @shoptest_reviews_product_status_helpful_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'reviews'
      AND index_name = 'idx_reviews_product_status_helpful'
);
SET @shoptest_reviews_product_status_helpful_ddl := IF(
    @shoptest_reviews_product_status_helpful_exists = 0,
    'ALTER TABLE reviews ADD INDEX idx_reviews_product_status_helpful (product_id, status, helpful_count, id)',
    'SELECT 1'
);
PREPARE shoptest_reviews_product_status_helpful_stmt FROM @shoptest_reviews_product_status_helpful_ddl;
EXECUTE shoptest_reviews_product_status_helpful_stmt;
DEALLOCATE PREPARE shoptest_reviews_product_status_helpful_stmt;

SET @shoptest_coupons_code_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND column_name = 'code'
);
SET @shoptest_coupons_code_ddl := IF(
    @shoptest_coupons_code_exists = 0,
    'ALTER TABLE coupons ADD COLUMN code VARCHAR(64) NULL',
    'SELECT 1'
);
PREPARE shoptest_coupons_code_stmt FROM @shoptest_coupons_code_ddl;
EXECUTE shoptest_coupons_code_stmt;
DEALLOCATE PREPARE shoptest_coupons_code_stmt;

SET @shoptest_coupons_code_unique_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND index_name = 'uk_coupons_code'
);
SET @shoptest_coupons_code_unique_ddl := IF(
    @shoptest_coupons_code_unique_exists = 0,
    'ALTER TABLE coupons ADD UNIQUE KEY uk_coupons_code (code)',
    'SELECT 1'
);
PREPARE shoptest_coupons_code_unique_stmt FROM @shoptest_coupons_code_unique_ddl;
EXECUTE shoptest_coupons_code_unique_stmt;
DEALLOCATE PREPARE shoptest_coupons_code_unique_stmt;

SET @shoptest_orders_customer_note_exists := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND column_name = 'customer_note'
);
SET @shoptest_orders_customer_note_ddl := IF(
    @shoptest_orders_customer_note_exists = 0,
    'ALTER TABLE orders ADD COLUMN customer_note VARCHAR(500) NULL',
    'SELECT 1'
);
PREPARE shoptest_orders_customer_note_stmt FROM @shoptest_orders_customer_note_ddl;
EXECUTE shoptest_orders_customer_note_stmt;
DEALLOCATE PREPARE shoptest_orders_customer_note_stmt;
