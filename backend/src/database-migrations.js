async function hasColumn(connection, dbName, tableName, columnName) {
  const [[result]] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [dbName, tableName, columnName]
  );
  return Number(result.count) > 0;
}

async function hasIndex(connection, dbName, tableName, indexName) {
  const [[result]] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [dbName, tableName, indexName]
  );
  return Number(result.count) > 0;
}

export async function ensureDatabaseMigrations(connection, dbName) {
  await connection.query(
    `CREATE TABLE IF NOT EXISTS ai_history (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      service VARCHAR(40) NOT NULL,
      source VARCHAR(20) NOT NULL DEFAULT 'rules',
      source_detail VARCHAR(255) NOT NULL DEFAULT '',
      input_text TEXT NULL,
      output_json JSON NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id),
      KEY idx_ai_history_service (service),
      KEY idx_ai_history_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await connection.query(
    `CREATE TABLE IF NOT EXISTS finance_settings (
      id TINYINT UNSIGNED NOT NULL,
      initial_capital BIGINT UNSIGNED NOT NULL DEFAULT 0,
      monthly_operating_cost BIGINT UNSIGNED NOT NULL DEFAULT 0,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await connection.query('DROP TABLE IF EXISTS menu_costs');
  await connection.query('INSERT IGNORE INTO finance_settings (id) VALUES (1)');

  if (!await hasColumn(connection, dbName, 'menus', 'stok_umum')) {
    await connection.query(
      'ALTER TABLE menus ADD COLUMN stok_umum INT UNSIGNED NOT NULL DEFAULT 0 AFTER available'
    );
  }
  if (!await hasColumn(connection, dbName, 'orders', 'source')) {
    await connection.query(
      "ALTER TABLE orders ADD COLUMN source VARCHAR(30) NOT NULL DEFAULT 'live' AFTER total_amount"
    );
  }
  if (!await hasIndex(connection, dbName, 'orders', 'idx_orders_source')) {
    await connection.query('ALTER TABLE orders ADD KEY idx_orders_source (source)');
  }
  if (!await hasColumn(connection, dbName, 'orders', 'source_order_id')) {
    await connection.query(
      'ALTER TABLE orders ADD COLUMN source_order_id BIGINT UNSIGNED NULL AFTER source'
    );
  }
  if (!await hasColumn(connection, dbName, 'orders', 'customer_phone')) {
    await connection.query(
      'ALTER TABLE orders ADD COLUMN customer_phone VARCHAR(30) NULL AFTER customer_name'
    );
  }
}
