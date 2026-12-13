CREATE TABLE IF NOT EXISTS guest_cart_merge_receipts (
    user_id BIGINT NOT NULL,
    source_line_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    selection_hash BINARY(32) NOT NULL,
    merged_quantity INT NOT NULL,
    PRIMARY KEY (user_id, source_line_id, product_id, selection_hash),
    CONSTRAINT fk_guest_merge_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
