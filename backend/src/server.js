import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import app from './app.js';
import pool from './config/database.js';
import { ensureDatabaseMigrations } from './database-migrations.js';
import { startDailyReminderScheduler } from './services/daily-reminder.scheduler.js';
import {
  importMenus,
  parseMenuCsv,
  resolveMenuCsvPath,
} from './services/menu-import.service.js';
import {
  importTransactions,
  parseTransactionsCsv,
  resolveTransactionsCsvPath,
} from './services/transaction-import.service.js';

const port = Number(process.env.PORT || 3000);
const jwtSecret = process.env.JWT_SECRET || '';

if (jwtSecret.length < 32 || jwtSecret.includes('ganti-dengan-secret')) {
  console.error('JWT_SECRET wajib diisi dengan secret acak minimal 32 karakter.');
  process.exit(1);
}

try {
  await pool.query('SELECT 1');
} catch (error) {
  console.error('Tidak dapat terhubung ke MySQL. Periksa konfigurasi backend/.env.');
  console.error(error.message);
  process.exit(1);
}

try {
  const connection = await pool.getConnection();
  try {
    const dbName = process.env.DB_NAME || 'pesanku_db';
    const currentDir = new URL('.', import.meta.url);
    const schema = await readFile(new URL('../database/schema.sql', currentDir), 'utf8');
    for (const statement of schema.split(';').map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
    await ensureDatabaseMigrations(connection, dbName);
  } finally {
    connection.release();
  }
  console.log('Migrasi database berhasil dijalankan.');

  const menuCsvPath = resolveMenuCsvPath();
  const menuCsv = await readFile(menuCsvPath, 'utf8');
  const menus = parseMenuCsv(menuCsv);
  const menuResult = await importMenus(menus);
  console.log(`${menuResult.imported} menu disinkronkan dari ${menuCsvPath}.`);

  const transactionCsvPath = resolveTransactionsCsvPath();
  const transactionCsv = await readFile(transactionCsvPath, 'utf8');
  const transactionData = parseTransactionsCsv(transactionCsv);
  const transactionResult = await importTransactions(transactionData);
  console.log(
    `${transactionResult.importedOrders} pesanan dan ${transactionResult.importedItems} item disinkronkan dari ${transactionCsvPath}.`
  );
} catch (error) {
  console.error('Sinkronisasi data Data Science saat startup gagal. Backend tidak dijalankan.');
  console.error(error.message);
  await pool.end();
  process.exit(1);
}

const server = app.listen(port, () => {
  console.log(`PesanKu API berjalan di http://localhost:${port}/api`);
});
const stopReminderScheduler = startDailyReminderScheduler();

async function shutdown() {
  stopReminderScheduler();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
