-- NULL distinguishes pre-migration orders whose original bundle size is unknown.
SET @stock_units_ddl := IF(
    EXISTS(SELECT 1 FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'order_items'
             AND column_name = 'stock_units_per_quantity'),
    'SELECT 1',
    'ALTER TABLE order_items ADD COLUMN stock_units_per_quantity INT NULL'
);
PREPARE stock_units_stmt FROM @stock_units_ddl;
EXECUTE stock_units_stmt;
DEALLOCATE PREPARE stock_units_stmt;
