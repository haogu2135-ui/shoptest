-- Match products.name without shrinking installations with wider snapshots.
SET @order_name_ddl := IF(
    EXISTS(SELECT 1 FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'order_items'
             AND column_name = 'product_name_snapshot' AND character_maximum_length < 200),
    'ALTER TABLE order_items MODIFY COLUMN product_name_snapshot VARCHAR(200) NULL',
    'SELECT 1'
);
PREPARE order_name_stmt FROM @order_name_ddl;
EXECUTE order_name_stmt;
DEALLOCATE PREPARE order_name_stmt;
