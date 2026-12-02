-- Round 8 commercial hardening, query performance & durable email outbox migration:
-- 1. Add idx_audit_resource_created on security_audit_logs (resource_type, resource_id, created_at, id)
-- 2. Add idx_payments_status_updated on payments (status, updated_at)
-- 3. Add idx_orders_invoice_status_created on orders (invoice_requested, status, created_at)
-- 4. Add idx_inventory_stock_ledger_created_event on inventory_stock_ledger (created_at, event_type)
-- 5. Create email_delivery_logs table for durable SMTP failure logging, retry & admin replay
-- Safe and idempotent for both fresh and existing MySQL databases.

-- 1. security_audit_logs(resource_type, resource_id, created_at, id) covering index for per-order timelines
SET @shoptest_audit_resource_created_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'security_audit_logs'
      AND index_name = 'idx_audit_resource_created'
);
SET @shoptest_audit_resource_created_ddl := IF(
    @shoptest_audit_resource_created_exists = 0,
    'ALTER TABLE security_audit_logs ADD INDEX idx_audit_resource_created (resource_type, resource_id, created_at, id)',
    'SELECT 1'
);
PREPARE shoptest_audit_resource_created_stmt FROM @shoptest_audit_resource_created_ddl;
EXECUTE shoptest_audit_resource_created_stmt;
DEALLOCATE PREPARE shoptest_audit_resource_created_stmt;

-- 2. payments(status, updated_at) covering index for reconciliation & stuck-refund queues
SET @shoptest_payments_status_updated_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'payments'
      AND index_name = 'idx_payments_status_updated'
);
SET @shoptest_payments_status_updated_ddl := IF(
    @shoptest_payments_status_updated_exists = 0,
    'ALTER TABLE payments ADD INDEX idx_payments_status_updated (status, updated_at)',
    'SELECT 1'
);
PREPARE shoptest_payments_status_updated_stmt FROM @shoptest_payments_status_updated_ddl;
EXECUTE shoptest_payments_status_updated_stmt;
DEALLOCATE PREPARE shoptest_payments_status_updated_stmt;

-- 3. orders(invoice_requested, status, created_at) covering index for admin tax-invoice order queues
SET @shoptest_orders_invoice_status_created_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'orders'
      AND index_name = 'idx_orders_invoice_status_created'
);
SET @shoptest_orders_invoice_status_created_ddl := IF(
    @shoptest_orders_invoice_status_created_exists = 0,
    'ALTER TABLE orders ADD INDEX idx_orders_invoice_status_created (invoice_requested, status, created_at)',
    'SELECT 1'
);
PREPARE shoptest_orders_invoice_status_created_stmt FROM @shoptest_orders_invoice_status_created_ddl;
EXECUTE shoptest_orders_invoice_status_created_stmt;
DEALLOCATE PREPARE shoptest_orders_invoice_status_created_stmt;

-- 4. inventory_stock_ledger(created_at, event_type) covering index for cross-SKU stock movement audit
SET @shoptest_inventory_ledger_created_event_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'inventory_stock_ledger'
      AND index_name = 'idx_inventory_stock_ledger_created_event'
);
SET @shoptest_inventory_ledger_created_event_ddl := IF(
    @shoptest_inventory_ledger_created_event_exists = 0,
    'ALTER TABLE inventory_stock_ledger ADD INDEX idx_inventory_stock_ledger_created_event (created_at, event_type)',
    'SELECT 1'
);
PREPARE shoptest_inventory_ledger_created_event_stmt FROM @shoptest_inventory_ledger_created_event_ddl;
EXECUTE shoptest_inventory_ledger_created_event_stmt;
DEALLOCATE PREPARE shoptest_inventory_ledger_created_event_stmt;

-- 5. email_delivery_logs
CREATE TABLE IF NOT EXISTS email_delivery_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    template_type VARCHAR(40) NOT NULL,
    recipient_email VARCHAR(255) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    body_text TEXT NULL,
    body_html MEDIUMTEXT NULL,
    status VARCHAR(24) NOT NULL,
    attempt_count INT NOT NULL DEFAULT 0,
    max_attempts INT NOT NULL DEFAULT 3,
    next_retry_at DATETIME NULL,
    reference_type VARCHAR(40) NULL,
    reference_id VARCHAR(80) NULL,
    last_error VARCHAR(500) NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    INDEX idx_email_delivery_status_retry (status, next_retry_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
