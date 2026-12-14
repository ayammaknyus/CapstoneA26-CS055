import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';

const originalDbName = process.env.DB_NAME;
const dbName = `pesanku_backend_test_${process.pid}_${Date.now()}`;
const dbOptions = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  connectTimeout: 5000,
};
const ownerEmail = 'backend-test@example.invalid';
const ownerPassword = 'temporary-test-password';
let admin;
let pool;
let appServer;
let ownerToken;
let orderId;
let trackCode;
let chickenId;
let riceId;
let drinkId;
let baseUrl;
let importMenus;
let parseMenuCsv;
let importTransactions;
let parseTransactionsCsv;
let createdDatabase = false;

async function request(route, { method = 'GET', token, body, origin } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (origin) headers.origin = origin;
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { response, body: await response.json() };
}

before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  delete process.env.GEMINI_API_KEY;
  process.env.DISABLE_FLASK_AI = '1';
  process.env.DISABLE_WHATSAPP_OUTBOUND = '1';
  process.env.DB_NAME = dbName;
  admin = await mysql.createConnection({ ...dbOptions, multipleStatements: true });
  const [existing] = await admin.query(
    'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
    [dbName]
  );
  assert.equal(existing.length, 0, 'Database pengujian sementara sudah ada.');
  await admin.query(`CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  createdDatabase = true;
  await admin.query(`USE \`${dbName}\``);
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const schema = await readFile(path.resolve(currentDir, '../database/schema.sql'), 'utf8');
  await admin.query(schema);
  await admin.query('ALTER TABLE orders DROP COLUMN source_order_id');
  await admin.query('ALTER TABLE orders DROP INDEX idx_orders_source');
  await admin.query('ALTER TABLE orders DROP COLUMN source');
  const { ensureDatabaseMigrations } = await import('../src/database-migrations.js');
  await ensureDatabaseMigrations(admin, dbName);
  const [[migrationColumns]] = await admin.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'orders'
       AND COLUMN_NAME IN ('source', 'source_order_id')`,
    [dbName]
  );
  assert.equal(Number(migrationColumns.count), 2, 'migrasi startup menambahkan kolom provenance yang belum ada');

  await admin.execute(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
    ['Backend Test', ownerEmail, await bcrypt.hash(ownerPassword, 4), 'owner']
  );

  chickenId = randomUUID();
  riceId = randomUUID();
  drinkId = randomUUID();
  const menus = [
    [chickenId, 'Nasi Ayam Uji', 'Makanan', 15000, 'Menu test ayam', 1, 0, 5, 0, 0, 0],
    [riceId, 'Nasi Uji', 'Makanan', 8000, 'Menu test biasa', 1, 5, 0, 0, 0, 0],
    [drinkId, 'Es Uji', 'Minuman', 9000, 'Minuman test', 1, 0, 0, 0, 0, 0],
  ];
  for (const menu of menus) {
    await admin.execute(
      `INSERT INTO menus
        (id, name, category, price, description, available, stok_umum, stok_dada, stok_paha_bawah, stok_sayap, stok_paha_atas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      menu
    );
  }
  await admin.end();
  admin = undefined;

  ({ importMenus, parseMenuCsv } = await import('../src/services/menu-import.service.js'));
  ({ importTransactions, parseTransactionsCsv } = await import('../src/services/transaction-import.service.js'));
  const { default: app } = await import('../src/app.js');
  const database = await import('../src/config/database.js');
  pool = database.default;
  appServer = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => appServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${appServer.address().port}/api`;
});

after(async () => {
  if (appServer) await new Promise((resolve) => appServer.close(resolve));
  if (pool) await pool.end();
  if (admin) await admin.end();
  if (createdDatabase) {
    const cleanup = await mysql.createConnection(dbOptions);
    try {
      await cleanup.query(`DROP DATABASE \`${dbName}\``);
    } finally {
      await cleanup.end();
    }
  }
  if (originalDbName === undefined) delete process.env.DB_NAME;
  else process.env.DB_NAME = originalDbName;
});

test('health endpoint and public menu listing', async () => {
  const health = await request('/health');
  assert.equal(health.response.status, 200);
  assert.equal(health.body.status, 'ok');

  const menus = await request('/menus');
  assert.equal(menus.response.status, 200);
  assert.equal(menus.body.length, 3);
  assert.ok(menus.body.some((menu) => menu.id === chickenId));
});

test('login validates credentials and returns an owner token', async () => {
  const malformed = await request('/auth/login', {
    method: 'POST',
    body: { email: 'bad', password: '' },
  });
  assert.equal(malformed.response.status, 400);

  const login = await request('/auth/login', {
    method: 'POST',
    body: { email: ownerEmail, password: ownerPassword },
  });
  assert.equal(login.response.status, 200);
  assert.equal(login.body.user.email, ownerEmail);
  ownerToken = login.body.token;

  const wrongPassword = await request('/auth/login', {
    method: 'POST',
    body: { email: ownerEmail, password: 'wrong-password' },
  });
  assert.equal(wrongPassword.response.status, 401);
});

test('authentication protects owner endpoints', async () => {
  const identity = await request('/auth/me', { token: ownerToken });
  assert.equal(identity.response.status, 200);
  assert.equal(identity.body.user.role, 'owner');
  assert.equal((await request('/orders')).response.status, 401);
  assert.equal((await request('/reports/summary')).response.status, 401);
});

test('menus can be created, updated, deleted, and validated', async () => {
  const created = await request('/menus', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Tempe Tes', category: 'Makanan', price: 6000, stokUmum: 3 },
  });
  assert.equal(created.response.status, 201);
  assert.equal(created.body.stokUmum, 3);

  const updated = await request(`/menus/${created.body.id}`, {
    method: 'PUT',
    token: ownerToken,
    body: { price: 7000 },
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.price, 7000);

  const deleted = await request(`/menus/${created.body.id}`, {
    method: 'DELETE',
    token: ownerToken,
  });
  assert.equal(deleted.response.status, 200);
  assert.equal(deleted.body.ok, true);

  const invalid = await request('/menus', {
    method: 'POST',
    token: ownerToken,
    body: { name: '', category: 'invalid', price: -1 },
  });
  assert.equal(invalid.response.status, 400);
});

test('orders validate input, create snapshots, and deduct stock', async () => {
  const invalid = await request('/orders', { method: 'POST', body: {} });
  assert.equal(invalid.response.status, 400);
  assert.equal((await request('/orders/code/bad')).response.status, 400);

  const created = await request('/orders', {
    method: 'POST',
    body: {
      customerName: 'Pembeli Tes',
      notes: 'uji backend',
      items: [
        { menuId: chickenId, qty: 2, options: { chickenPart: 'dada' } },
        { menuId: riceId, qty: 2 },
        { menuId: drinkId, qty: 1 },
      ],
    },
  });
  assert.equal(created.response.status, 201);
  assert.match(created.body.code, /^PK-\d{4,6}$/);
  assert.equal(created.body.totalItems, 5);
  assert.equal(created.body.totalAmount, 55000);
  assert.equal(created.body.items.length, 3);
  orderId = created.body.id;
  trackCode = created.body.code;

  const menus = (await request('/menus')).body;
  assert.equal(menus.find((menu) => menu.id === chickenId).stokDada, 3);
  assert.equal(menus.find((menu) => menu.id === riceId).stokUmum, 3);
});

test('tracking and order listing return the expected order shape', async () => {
  const tracked = await request(`/orders/code/${trackCode.toLowerCase()}`);
  assert.equal(tracked.response.status, 200);
  assert.equal(Array.isArray(tracked.body), false);
  assert.equal(tracked.body.id, orderId);

  const orders = await request('/orders', { token: ownerToken });
  assert.equal(orders.response.status, 200);
  assert.equal(orders.body.length, 1);
  assert.equal(orders.body[0].id, orderId);
});

test('insufficient stock rolls back order and inventory changes', async () => {
  const conflict = await request('/orders', {
    method: 'POST',
    body: {
      customerName: 'Pembeli Tes',
      items: [{ menuId: chickenId, qty: 4, options: { chickenPart: 'dada' } }],
    },
  });
  assert.equal(conflict.response.status, 409);

  const menus = (await request('/menus')).body;
  assert.equal(menus.find((menu) => menu.id === chickenId).stokDada, 3);
  const orders = (await request('/orders', { token: ownerToken })).body;
  assert.equal(orders.length, 1);
});

test('order status can be updated and invalid status is rejected', async () => {
  const updated = await request(`/orders/${orderId}/status`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'Selesai' },
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.status, 'Selesai');

  const invalid = await request(`/orders/${orderId}/status`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'invalid' },
  });
  assert.equal(invalid.response.status, 400);
});

test('finance settings persist capital and monthly operating cost', async () => {
  const saved = await request('/reports/finance', {
    method: 'PUT',
    token: ownerToken,
    body: {
      initialCapital: 1000000,
      monthlyOperatingCost: 250000,
    },
  });
  assert.equal(saved.response.status, 200);
  assert.equal(saved.body.settings.initialCapital, 1000000);
  assert.equal(saved.body.settings.monthlyOperatingCost, 250000);
  assert.equal(saved.body.forecastStatus, 'insufficient-history');

  const loaded = await request('/reports/finance', { token: ownerToken });
  assert.equal(loaded.response.status, 200);
  assert.equal(loaded.body.settings.initialCapital, 1000000);
  assert.equal(loaded.body.settings.monthlyOperatingCost, 250000);
});

test('public automatic order draft works without Gemini key and does not store it', async () => {
  const draft = await request('/orders/ai-draft', {
    method: 'POST',
    body: { text: 'Pesan 2 Nasi Ayam Uji dada' },
  });
  assert.equal(draft.response.status, 200);
  assert.equal(draft.body.items.length, 1);
  assert.equal(draft.body.items[0].menuId, chickenId);
  assert.equal(draft.body.items[0].qty, 2);
  assert.equal(draft.body.totalAmount, 30000);
  assert.equal(draft.body.source, 'rules');

  const chatDraft = await request('/orders/ai-draft', {
    method: 'POST',
    body: { text: 'Pesan 2 Nasi Ayam Uji paha atas, nasi daun jeruk ga dicetak' },
  });
  assert.equal(chatDraft.response.status, 200);
  assert.equal(chatDraft.body.items.length, 1);
  assert.equal(chatDraft.body.items[0].qty, 2);
  assert.equal(chatDraft.body.items[0].options.chickenPart, 'pahaAtas');
  assert.equal(chatDraft.body.items[0].options.jenisNasi, 'daun-jeruk');
  assert.equal(chatDraft.body.items[0].options.nasiDicetak, 'tidak');
});

test('reports return summary, analytics, and insights', async () => {
  const summary = await request('/reports/summary', { token: ownerToken });
  assert.equal(summary.response.status, 200);
  assert.equal(summary.body.totalRevenue, 55000);
  assert.equal(summary.body.totalTransactions, 1);

  const analytics = await request('/reports/analytics', { token: ownerToken });
  assert.equal(analytics.response.status, 200);
  assert.equal(analytics.body.metrics.netRevenue, 55000);

  const insights = await request('/reports/ai/insights', { token: ownerToken });
  assert.equal(insights.response.status, 200);
  assert.ok(Array.isArray(insights.body.recommendations));

  const forecast = await request('/reports/forecast', { token: ownerToken });
  assert.equal(forecast.response.status, 200);
  assert.ok(Array.isArray(forecast.body.forecast));
  assert.ok(forecast.body.models?.ridge_regression);
});

test('menu CSV import synchronizes matching IDs, preserves outside menus and existing stock', async () => {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const csv = await readFile(path.join(projectRoot, 'data-science/data/Dataset A26-CS055.csv'), 'utf8');
  const menus = parseMenuCsv(csv);
  assert.equal(menus.length, 6);
  assert.equal(menus.find((menu) => menu.id === 'm1').price, 15000);
  assert.equal(menus.find((menu) => menu.id === 'm1').stok_dada, 20);
  assert.equal(menus.find((menu) => menu.id === 'm6').available, false);
  assert.equal(menus.find((menu) => menu.id === 'm6').stok_dada, 0);

  await pool.execute(
    `INSERT INTO menus (id, name, category, price, description, available, stok_umum)
     VALUES ('m7', 'Menu lokal', 'Tambahan', 6000, '', 1, 4)`
  );
  const result = await importMenus(menus, pool);
  assert.equal(result.imported, 6);

  const [rows] = await pool.query(
    'SELECT id, name, available, stok_dada FROM menus WHERE id IN (?, ?, ?)',
    ['m1', 'm6', 'm7']
  );
  const importedChicken = rows.find((menu) => menu.id === 'm1');
  const importedDori = rows.find((menu) => menu.id === 'm6');
  assert.equal(importedChicken.name, 'Nasi Ayam Goreng Kremes');
  assert.equal(importedChicken.stok_dada, 20);
  assert.equal(importedDori.available, 0);
  assert.equal(importedDori.stok_dada, 0);
  assert.equal(rows.find((menu) => menu.id === 'm7').name, 'Menu lokal');

  await pool.execute('UPDATE menus SET stok_dada = 7 WHERE id = ?', ['m1']);
  await importMenus(menus, pool);
  const [[preservedStock]] = await pool.execute('SELECT stok_dada FROM menus WHERE id = ?', ['m1']);
  assert.equal(preservedStock.stok_dada, 7);
});

test('transaction CSV import preserves details, is idempotent, and reports combined analytics', async () => {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const menuCsv = await readFile(path.join(projectRoot, 'data-science/data/Dataset A26-CS055.csv'), 'utf8');
  await importMenus(parseMenuCsv(menuCsv), pool);

  const sourceCsv = await readFile(path.join(projectRoot, 'data-science/data/transaksi_flat.csv'), 'utf8');
  const parsed = parseTransactionsCsv(sourceCsv);
  assert.equal(parsed.orders.length, 608);
  assert.equal(parsed.items.length, 784);
  assert.equal(
    parsed.orders.filter((order) => order.status !== 'Dibatalkan')
      .reduce((sum, order) => sum + order.totalAmount, 0),
    14955000
  );
  parsed.orders.forEach((order) => { order.code = `PK-9${order.code.slice(3)}`; });
  parsed.items.forEach((item) => { item.code = `PK-9${item.code.slice(3)}`; });

  const result = await importTransactions(parsed, pool);
  assert.deepEqual(result, { importedOrders: 608, importedItems: 784 });
  const [counts] = await pool.query(
    `SELECT COUNT(DISTINCT o.id) AS orders, COUNT(oi.id) AS items
     FROM orders o
     LEFT JOIN order_items oi ON oi.order_id = o.id
     WHERE o.source = 'data-science'`
  );
  assert.equal(Number(counts[0].orders), 608);
  assert.equal(Number(counts[0].items), 784);
  const [[importedSample]] = await pool.query(
    `SELECT DATE_FORMAT(o.created_at, '%Y-%m-%d %H:%i:%s') AS createdAt,
            o.source_order_id AS sourceOrderId,
            JSON_UNQUOTE(JSON_EXTRACT(oi.options, '$.chickenPart')) AS chickenPart,
            JSON_UNQUOTE(JSON_EXTRACT(oi.options, '$.jenisNasi')) AS rice
     FROM orders o
     INNER JOIN order_items oi ON oi.order_id = o.id
     WHERE o.code = 'PK-91001'
     LIMIT 1`
  );
  assert.equal(importedSample.createdAt, '2026-11-02 04:07:18');
  assert.equal(Number(importedSample.sourceOrderId), 1);
  assert.equal(importedSample.chickenPart, 'sayap');
  assert.equal(importedSample.rice, 'putih');

  await importTransactions(parsed, pool);
  const [[repeatCounts]] = await pool.query(
    `SELECT COUNT(*) AS orders,
            (SELECT COUNT(*) FROM order_items oi INNER JOIN orders o ON o.id = oi.order_id
             WHERE o.source = 'data-science') AS items
     FROM orders WHERE source = 'data-science'`
  );
  assert.equal(Number(repeatCounts.orders), 608);
  assert.equal(Number(repeatCounts.items), 784);

  const conflicting = {
    orders: parsed.orders.map((order, index) => (
      index === 0 ? { ...order, code: trackCode } : { ...order }
    )),
    items: parsed.items.map((item) => (
      item.code === parsed.orders[0].code ? { ...item, code: trackCode } : { ...item }
    )),
  };
  await assert.rejects(() => importTransactions(conflicting, pool), /sudah digunakan transaksi operasional/);
  const changedSourceId = {
    orders: parsed.orders.map((order, index) => (
      index === 0 ? { ...order, sourceOrderId: order.sourceOrderId + 1000 } : { ...order }
    )),
    items: parsed.items,
  };
  await assert.rejects(() => importTransactions(changedSourceId, pool), /ID sumber .* berubah/);
  const [[sourceCount]] = await pool.query(
    "SELECT COUNT(*) AS count FROM orders WHERE source = 'data-science'"
  );
  assert.equal(Number(sourceCount.count), 608, 'konflik harus membatalkan seluruh perubahan import');

  const analytics = await request('/reports/data-science', { token: ownerToken });
  assert.equal(analytics.response.status, 200);
  assert.equal(analytics.body.metrics.totalOrders, 609);
  assert.equal(analytics.body.metrics.revenue, 15010000);
  assert.equal(analytics.body.metrics.totalItems, 990);
  assert.ok(analytics.body.dailySales.length > 0);
  assert.ok(analytics.body.preferences.some((preference) => preference.title === 'Bagian Ayam'));
});

test('unknown endpoints and disallowed CORS origins are rejected', async () => {
  assert.equal((await request('/unknown-endpoint')).response.status, 404);
  assert.equal((await request('/health', { origin: 'https://not-allowed.example' })).response.status, 403);
});

test('role-separated chatbots enforce boundaries, spiciness guard, before-HPP label, and low-stock threshold', async () => {
  // Pembeli menanyakan menu & harga
  const custMenu = await request('/orders/chat', {
    method: 'POST',
    body: { question: 'Menu apa yang tersedia hari ini dan berapa harga Nasi Ayam Goreng Kremes?' },
  });
  assert.equal(custMenu.response.status, 200);
  assert.equal(custMenu.body.classification.intent, 'produk');
  assert.equal(custMenu.body.classification.routedFlow, 'vector-rag-menu');
  assert.match(custMenu.body.answer, /15\.000/);

  // Pembeli menanyakan kepedasan yang tidak tercatat -> tidak menebak, arahkan ke penjual
  const custSpice = await request('/orders/chat', {
    method: 'POST',
    body: { question: 'Apakah Nasi Ayam Bumbu Madura pedas?' },
  });
  assert.equal(custSpice.response.status, 200);
  assert.match(custSpice.body.answer, /penjual/i);
  assert.doesNotMatch(custSpice.body.answer, /memang pedas/i);

  // Pembeli mencoba menanyakan omzet/laba/stok internal -> diblokir oleh batas peran
  const custBlocked = await request('/orders/chat', {
    method: 'POST',
    body: { question: 'Berapa omzet hari ini, estimasi laba, dan stok dada menipis?' },
  });
  assert.equal(custBlocked.response.status, 200);
  assert.equal(custBlocked.body.classification.routedFlow, 'access-boundary-guard');
  assert.doesNotMatch(custBlocked.body.answer, /55\.000/);

  // Intent keluhan & di luar konteks diarahkan ke alur berbeda
  const custComplaint = await request('/orders/chat', {
    method: 'POST',
    body: { question: 'Pesanan saya salah dan datang terlambat' },
  });
  assert.equal(custComplaint.body.classification.intent, 'keluhan');
  assert.equal(custComplaint.body.classification.routedFlow, 'complaint-escalation-flow');

  const custOoc = await request('/orders/chat', {
    method: 'POST',
    body: { question: 'Bagaimana prakiraan cuaca Jakarta hari ini?' },
  });
  assert.equal(custOoc.body.classification.intent, 'di_luar_konteks');
  assert.equal(custOoc.body.classification.routedFlow, 'out-of-context-guard');

  // Pemilik menanyakan omzet hari ini, estimasi laba sebelum HPP, dan stok menipis (termasuk stok_dada=0/3)
  const ownerChat = await request('/reports/ai/chat', {
    method: 'POST',
    token: ownerToken,
    body: { question: 'Berapa omzet hari ini, estimasi laba hari ini, dan stok apa yang menipis?' },
  });
  assert.equal(ownerChat.response.status, 200);
  assert.match(ownerChat.body.answer, /sebelum HPP/i);
  assert.match(ownerChat.body.answer, /bukan laba bersih/i);
  assert.equal(ownerChat.body.lowStockThreshold, 5);
  assert.ok(Array.isArray(ownerChat.body.lowStockItems));
  assert.ok(ownerChat.body.lowStockItems.some((item) => item.menuName === 'Nasi Ayam Uji'));

  // Endpoint pemilik tidak boleh diakses pembeli tanpa login
  const unauthOwnerChat = await request('/reports/ai/chat', {
    method: 'POST',
    body: { question: 'Omzet hari ini?' },
  });
  assert.equal(unauthOwnerChat.response.status, 401);
});

test('intent evaluation includes >=10 out-of-context tests and OpenAPI Swagger UI is served', async () => {
  const intentEval = await request('/reports/ai/intent/evaluate', { token: ownerToken });
  assert.equal(intentEval.response.status, 200);
  assert.ok(intentEval.body.testSamples >= 30);
  assert.ok(intentEval.body.outOfContextReport.totalTested >= 10);
  assert.equal(intentEval.body.outOfContextReport.passRate, 1);

  const spec = await request('/openapi.json');
  assert.equal(spec.response.status, 200);
  assert.ok(spec.body.paths['/orders/chat']);
  assert.ok(spec.body.paths['/reports/ai/chat']);
  assert.ok(spec.body.paths['/reports/ai/intent/evaluate']);

  const docsRes = await fetch(`${baseUrl}/docs/`);
  assert.equal(docsRes.status, 200);
  const docsHtml = await docsRes.text();
  assert.match(docsHtml, /swagger-ui/i);
});

test('Fonnte WhatsApp integration handles outbound send, order phone snapshot, and inbound webhook chatbot reply', async () => {
  const { normalizeWhatsAppPhone, sendWhatsAppMessage } = await import('../src/services/whatsapp.service.js');
  assert.equal(normalizeWhatsAppPhone('0812-3456-7890'), '6281234567890');

  const prevDisable = process.env.DISABLE_WHATSAPP_OUTBOUND;
  const prevUrl = process.env.WHATSAPP_API_URL;
  const prevKey = process.env.WHATSAPP_API_KEY;
  const originalFetch = globalThis.fetch;

  const sentCalls = [];
  try {
    delete process.env.DISABLE_WHATSAPP_OUTBOUND;
    process.env.WHATSAPP_API_URL = 'https://api.fonnte.com/send';
    process.env.WHATSAPP_API_KEY = 'fonnte_test_token';

    globalThis.fetch = async (url, init) => {
      if (String(url) === 'https://api.fonnte.com/send') {
        const params = Object.fromEntries(new URLSearchParams(String(init.body)));
        sentCalls.push({ url, headers: init.headers, body: params });
        return new Response(JSON.stringify({ status: true, detail: 'success! message in queue' }), { status: 200 });
      }
      return originalFetch(url, init);
    };

    const direct = await sendWhatsAppMessage({ phone: '081234567890', message: 'Tes Fonnte' });
    assert.equal(direct.sent, true);
    assert.equal(direct.provider, 'fonnte');
    assert.equal(sentCalls[0].headers.Authorization, 'fonnte_test_token');
    assert.deepEqual(sentCalls[0].body, {
      target: '6281234567890',
      message: 'Tes Fonnte',
      countryCode: '62',
    });

    const sendRes = await request('/orders/whatsapp-send', {
      method: 'POST',
      token: ownerToken,
      body: { phone: '081234567890', message: 'Pesanan siap diambil' },
    });
    assert.equal(sendRes.response.status, 200);
    assert.equal(sendRes.body.sent, true);

    const webhookRes = await request('/webhooks/whatsapp', {
      method: 'POST',
      body: { sender: '081234567890', message: 'Berapa harga Nasi Ayam Goreng Kremes?' },
    });
    assert.equal(webhookRes.response.status, 200);
    assert.equal(webhookRes.body.ok, true);
    assert.match(webhookRes.body.reply, /15\.000/);
    assert.equal(webhookRes.body.delivery.sent, true);

    // Unauthorized outbound send rejected
    assert.equal((await request('/orders/whatsapp-send', { method: 'POST', body: { phone: '081234567890', message: 'hi' } })).response.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevDisable === undefined) delete process.env.DISABLE_WHATSAPP_OUTBOUND;
    else process.env.DISABLE_WHATSAPP_OUTBOUND = prevDisable;
    if (prevUrl === undefined) delete process.env.WHATSAPP_API_URL;
    else process.env.WHATSAPP_API_URL = prevUrl;
    if (prevKey === undefined) delete process.env.WHATSAPP_API_KEY;
    else process.env.WHATSAPP_API_KEY = prevKey;
  }
});
