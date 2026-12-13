// Run with scripts/run-bounded-task.sh node scripts/test-mysql-migrations.js.
// MySQL initialization exits after processing the init file. No client or live database is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const migrationDir = path.resolve(__dirname, '../src/main/resources/db/migration');
const migrations = fs.readdirSync(migrationDir).filter(file => /^V\d+__.*\.sql$/.test(file))
  .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
const versions = migrations.map(file => Number(file.match(/^V(\d+)/)[1]));
assert.deepEqual(versions.slice(0, 27), Array.from({ length: 27 }, (_, i) => i + 1));
const sql = file => fs.readFileSync(path.join(migrationDir, file), 'utf8');
const repeatable = fs.readdirSync(migrationDir).filter(file => /^R__.*\.sql$/.test(file)).sort().map(sql);
const oldOrder = `
INSERT INTO users (id, username, password) VALUES (91001, 'migration-fixture', 'unused'), (91002, 'merge-fixture', 'unused');
INSERT INTO categories (id, name) VALUES (91001, 'Migration category');
INSERT INTO products (id, name, price, stock, category_id) VALUES (91001, 'Migration item', 10, 9, 91001);
INSERT INTO orders (id, order_no, user_id, total_amount, shipping_address, payment_method) VALUES (91001, 'MIGRATION-TEST', 91001, 20, 'Test', 'STRIPE');
INSERT INTO order_items (order_id, product_id, quantity, price, product_name_snapshot) VALUES (91001, 91001, 2, 10, 'Original');
`;
const receipts = `
INSERT INTO guest_cart_merge_receipts VALUES (91002, -9007199254740991, 91001, UNHEX(SHA2('M', 256)), 2);
INSERT INTO guest_cart_merge_receipts VALUES (91002, -9007199254740991, 91001, UNHEX(SHA2('M', 256)), 3) ON DUPLICATE KEY UPDATE merged_quantity = 3;
INSERT INTO guest_cart_merge_receipts VALUES (91002, -9007199254740991, 91001, UNHEX(SHA2('L', 256)), 1);
INSERT INTO order_items (order_id, product_id, quantity, price, stock_units_per_quantity, product_name_snapshot) VALUES (91001, 91001, 1, 10, 3, REPEAT('X', 200));
`;

const root = fs.mkdtempSync('/tmp/shop-mysql-');
try {
  const input = path.join(root, 'migration.sql');
  const result = path.join(root, 'verified.tsv');
  const checks = `
START TRANSACTION;
UPDATE guest_cart_merge_receipts SET merged_quantity = 99;
UPDATE order_items SET stock_units_per_quantity = 99 WHERE order_id = 91001;
ROLLBACK;
SELECT COUNT(*), SUM(merged_quantity) INTO @lines, @units FROM guest_cart_merge_receipts WHERE user_id = 91002;
DELETE FROM users WHERE id = 91002;
SELECT @lines, @units, (SELECT COUNT(*) FROM guest_cart_merge_receipts WHERE user_id = 91002),
       SUM(stock_units_per_quantity IS NULL), SUM(stock_units_per_quantity),
       SUM(product_name_snapshot = 'Original'), MAX(CHAR_LENGTH(product_name_snapshot)),
       (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'order_items'
        AND column_name = 'stock_units_per_quantity' AND data_type = 'int' AND is_nullable = 'YES')
INTO OUTFILE '${result}' FROM order_items WHERE order_id = 91001;
`;
  const upgrade = migrations.slice(24, 27).map(sql);
  fs.writeFileSync(input, ['CREATE DATABASE shop_fixture;', 'USE shop_fixture;', ...migrations.slice(0, 24).map(sql),
    oldOrder, ...upgrade, receipts, ...upgrade, ...migrations.slice(27).map(sql), ...repeatable, ...repeatable, checks].join('\n'), { mode: 0o600 });
  const credentials = process.getuid() === 0 ? { uid: 65534, gid: 65534 } : {};
  if (credentials.uid) {
    fs.chownSync(input, credentials.uid, credentials.gid);
    fs.chownSync(root, credentials.uid, credentials.gid);
  }
  const run = spawnSync('mysqld', ['--no-defaults', '--initialize-insecure', '--skip-networking', '--mysqlx=OFF',
    '--skip-log-bin', '--performance-schema=OFF', '--innodb-buffer-pool-size=32M', '--innodb-redo-log-capacity=16M',
    `--datadir=${root}/data`, `--tmpdir=${root}`, `--secure-file-priv=${root}`, `--init-file=${input}`,
    `--socket=${root}/mysql.sock`, `--pid-file=${root}/mysql.pid`], {
    ...credentials, cwd: root, env: { PATH: '/usr/sbin:/usr/bin', HOME: root }, encoding: 'utf8', timeout: 90000,
  });
  if (run.error) throw run.error;
  assert.ok(run.status === 0 && fs.existsSync(result) && !run.stderr.includes('[ERROR]'), run.stderr);
  assert.equal(fs.readFileSync(result, 'utf8').trim(), '2\t4\t0\t1\t3\t1\t200\t1');
  console.log(`PASS MySQL V1-V${versions.at(-1)}, V25-V27 replay, receipt isolation, cascade, rollback, order units and name snapshots`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
