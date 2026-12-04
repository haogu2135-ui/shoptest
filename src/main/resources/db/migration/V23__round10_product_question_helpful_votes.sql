-- Round 10 product Q&A helpfulness migration:
-- 1. Add helpful_count counter to product_questions
-- 2. Create product_question_helpful_votes table for per-user deduplicated helpful votes
-- Safe and idempotent for both fresh and existing MySQL databases.

SET @shoptest_pq_helpful_count_missing := (
    SELECT COUNT(*) = 0 FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'product_questions'
      AND column_name = 'helpful_count'
);
SET @shoptest_pq_helpful_count_ddl := IF(
    @shoptest_pq_helpful_count_missing > 0,
    'ALTER TABLE product_questions ADD COLUMN helpful_count INT NOT NULL DEFAULT 0',
    'SELECT 1'
);
PREPARE shoptest_pq_helpful_count_stmt FROM @shoptest_pq_helpful_count_ddl;
EXECUTE shoptest_pq_helpful_count_stmt;
DEALLOCATE PREPARE shoptest_pq_helpful_count_stmt;

CREATE TABLE IF NOT EXISTS product_question_helpful_votes (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    question_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_pq_helpful_votes_q_user (question_id, user_id),
    INDEX idx_pq_helpful_votes_user (user_id),
    CONSTRAINT fk_pq_helpful_votes_question FOREIGN KEY (question_id) REFERENCES product_questions(id) ON DELETE CASCADE,
    CONSTRAINT fk_pq_helpful_votes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
