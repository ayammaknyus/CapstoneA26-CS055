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
    `CREATE TABLE IF NOT EXISTS finance_settings (
      id TINYINT UNSIGNED NOT NULL,
      initial_capital BIGINT UNSIGNED NOT NULL DEFAULT 0,
      monthly_operating_cost BIGINT UNSIGNED NOT NULL DEFAULT 0,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await connection.query(
    `CREATE TABLE IF NOT EXISTS menu_costs (
      menu_id VARCHAR(36) NOT NULL,
      unit_cost BIGINT UNSIGNED NOT NULL,
      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      PRIMARY KEY (menu_id),
      CONSTRAINT fk_menu_costs_menu FOREIGN KEY (menu_id)
        REFERENCES menus (id) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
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
}
