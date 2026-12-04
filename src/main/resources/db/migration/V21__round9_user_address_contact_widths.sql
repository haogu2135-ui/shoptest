-- Round 9 user address contact column alignment:
-- 1. Widen user_addresses.recipient_name to VARCHAR(80) NOT NULL to match runtime config & UserAddressRequest
-- 2. Widen user_addresses.phone to VARCHAR(30) NOT NULL to match runtime config & UserAddressRequest
-- Safe and idempotent for both fresh and existing MySQL databases.

SET @shoptest_user_addresses_recipient_name_needs_widen := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'user_addresses'
      AND column_name = 'recipient_name'
      AND COALESCE(character_maximum_length, 0) < 80
);
SET @shoptest_user_addresses_recipient_name_ddl := IF(
    @shoptest_user_addresses_recipient_name_needs_widen > 0,
    'ALTER TABLE user_addresses MODIFY COLUMN recipient_name VARCHAR(80) NOT NULL',
    'SELECT 1'
);
PREPARE shoptest_user_addresses_recipient_name_stmt FROM @shoptest_user_addresses_recipient_name_ddl;
EXECUTE shoptest_user_addresses_recipient_name_stmt;
DEALLOCATE PREPARE shoptest_user_addresses_recipient_name_stmt;

SET @shoptest_user_addresses_phone_needs_widen := (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'user_addresses'
      AND column_name = 'phone'
      AND COALESCE(character_maximum_length, 0) < 30
);
SET @shoptest_user_addresses_phone_ddl := IF(
    @shoptest_user_addresses_phone_needs_widen > 0,
    'ALTER TABLE user_addresses MODIFY COLUMN phone VARCHAR(30) NOT NULL',
    'SELECT 1'
);
PREPARE shoptest_user_addresses_phone_stmt FROM @shoptest_user_addresses_phone_ddl;
EXECUTE shoptest_user_addresses_phone_stmt;
DEALLOCATE PREPARE shoptest_user_addresses_phone_stmt;
