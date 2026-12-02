-- Round 6 commercial integrity and analytics index migration:
-- 1. Add cart_items composite index (user_id, updated_at, quantity) to cover
--    abandoned-cart GROUP BY user_id HAVING MAX(updated_at) <= #{cutoff} queries.
-- Safe and idempotent for both fresh and existing MySQL databases.

SET @shoptest_cart_items_user_updated_qty_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'cart_items'
      AND index_name = 'idx_cart_items_user_updated_qty'
);
SET @shoptest_cart_items_user_updated_qty_ddl := IF(
    @shoptest_cart_items_user_updated_qty_exists = 0,
    'ALTER TABLE cart_items ADD INDEX idx_cart_items_user_updated_qty (user_id, updated_at, quantity)',
    'SELECT 1'
);
PREPARE shoptest_cart_items_user_updated_qty_stmt FROM @shoptest_cart_items_user_updated_qty_ddl;
EXECUTE shoptest_cart_items_user_updated_qty_stmt;
DEALLOCATE PREPARE shoptest_cart_items_user_updated_qty_stmt;
