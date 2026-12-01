-- Allow shoppers to claim distinct items in the same multi-item seckill campaign
-- up to each item's limit_per_user while preserving campaign/user/idempotency uniqueness.
-- Idempotent for both fresh and existing MySQL databases.

SET @shoptest_seckill_claim_item_user_idx_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'seckill_claims'
      AND index_name = 'idx_seckill_claim_campaign_item_user'
);
SET @shoptest_seckill_claim_item_user_idx_ddl := IF(
    @shoptest_seckill_claim_item_user_idx_exists = 0,
    'ALTER TABLE seckill_claims ADD INDEX idx_seckill_claim_campaign_item_user (campaign_id, item_id, user_id)',
    'SELECT 1'
);
PREPARE shoptest_seckill_claim_item_user_idx_stmt FROM @shoptest_seckill_claim_item_user_idx_ddl;
EXECUTE shoptest_seckill_claim_item_user_idx_stmt;
DEALLOCATE PREPARE shoptest_seckill_claim_item_user_idx_stmt;

SET @shoptest_seckill_claim_campaign_user_uk_exists := (
    SELECT COUNT(*) FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'seckill_claims'
      AND index_name = 'uk_seckill_claim_campaign_user'
);
SET @shoptest_seckill_claim_campaign_user_uk_ddl := IF(
    @shoptest_seckill_claim_campaign_user_uk_exists > 0,
    'ALTER TABLE seckill_claims DROP INDEX uk_seckill_claim_campaign_user',
    'SELECT 1'
);
PREPARE shoptest_seckill_claim_campaign_user_uk_stmt FROM @shoptest_seckill_claim_campaign_user_uk_ddl;
EXECUTE shoptest_seckill_claim_campaign_user_uk_stmt;
DEALLOCATE PREPARE shoptest_seckill_claim_campaign_user_uk_stmt;
