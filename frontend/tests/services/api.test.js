import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

let vite;
let authApi;
let menuApi;
let orderApi;
let reportApi;
let STORAGE_KEYS;
let parseJwt;

function createStorageMock() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

before(async () => {
  globalThis.sessionStorage = createStorageMock();
  globalThis.localStorage = createStorageMock();
  vite = await createServer({
    define: { 'import.meta.env.VITE_API_BASE_URL': '""' },
    server: { middlewareMode: true, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'silent',
  });
  ({ authApi, menuApi, orderApi, reportApi, STORAGE_KEYS } = await vite.ssrLoadModule('/src/services/api.js'));
  ({ parseJwt } = await vite.ssrLoadModule('/src/utils/jwt.js'));
});

beforeEach(() => {
  globalThis.sessionStorage.clear();
  globalThis.localStorage.clear();
});

after(async () => {
  await vite?.close();
});

test('authApi.login menyimpan JWT 3-segmen dengan limit 1 hari (86400 detik) di sessionStorage dan getSession memverifikasinya', async () => {
  const nowMs = 1764288000000;
  const session = await authApi.login('pemilik@maknyus.id', 'maknyus2026', { nowMs });

  assert.ok(session.token);
  assert.equal(session.token.split('.').length, 3);
  assert.equal(globalThis.sessionStorage.getItem(STORAGE_KEYS.JWT_TOKEN), session.token);

  const parsed = parseJwt(session.token);
  assert.equal(parsed.payload.email, 'pemilik@maknyus.id');
  assert.equal(parsed.payload.exp - parsed.payload.iat, 86400);

  const activeSession = authApi.getSession(nowMs + 12 * 3600 * 1000);
  assert.ok(activeSession);
  assert.equal(activeSession.user.email, 'pemilik@maknyus.id');
  assert.equal(activeSession.token, session.token);
});

test('authApi.getSession otomatis menghapus sesi jika token JWT melewati limit 1 hari atau berformat warisan non-JWT', async () => {
  const nowMs = 1764288000000;
  await authApi.login('pemilik@maknyus.id', 'maknyus2026', { nowMs });

  const expiredSession = authApi.getSession(nowMs + 86401 * 1000);
  assert.equal(expiredSession, null);
  assert.equal(globalThis.sessionStorage.getItem(STORAGE_KEYS.JWT_TOKEN), null);
  assert.equal(globalThis.sessionStorage.getItem(STORAGE_KEYS.SESSION), null);

  globalThis.sessionStorage.setItem(
    STORAGE_KEYS.SESSION,
    JSON.stringify({ token: 'mock-owner-token', user: { name: 'Legacy' } })
  );
  assert.equal(authApi.getSession(nowMs), null);
  assert.equal(globalThis.sessionStorage.getItem(STORAGE_KEYS.SESSION), null);

  globalThis.localStorage.setItem(
    STORAGE_KEYS.SESSION,
    JSON.stringify({ token: 'mock-owner-token', user: { name: 'LegacyLocal' } })
  );
  assert.equal(authApi.getSession(nowMs), null);
  assert.equal(globalThis.localStorage.getItem(STORAGE_KEYS.SESSION), null);
});

test('authApi, menuApi, dan orderApi menolak input tidak valid sesuai aturan validasi baru', async () => {
  await assert.rejects(
    () => authApi.login('bukan-email', 'maknyus2026'),
    /Format email tidak valid/
  );

  await assert.rejects(
    () => menuApi.create({ name: 'AB', category: 'Makanan', price: 15000 }),
    /Nama menu harus antara 3 hingga 80 karakter/
  );

  await assert.rejects(
    () => menuApi.create({ name: 'Ayam Spesial', category: 'Makanan', price: 200 }),
    /Harga menu harus antara Rp500 hingga Rp1\.000\.000/
  );

  await assert.rejects(
    () => orderApi.getByCode('INVALID-99'),
    /Format kode pesanan tidak valid/
  );

  await assert.rejects(
    () =>
      orderApi.create({
        customerName: 'A',
        notes: '',
        items: [{ menuId: 'm1', name: 'Ayam Geprek', price: 15000, qty: 1 }],
      }),
    /Nama pemesan harus antara 2 hingga 60 karakter/
  );
});

test('reportApi.getDataScienceAnalytics menyediakan data historis pada mode mock', async () => {
  const analytics = await reportApi.getDataScienceAnalytics();
  assert.equal(analytics.metrics.totalOrders, 538);
  assert.ok(analytics.dailySales.length > 0);
  assert.ok(Array.isArray(analytics.preferences));
});

test('menuApi menyimpan dan menormalisasi stok ayam per bagian, serta menolak stok tidak valid', async () => {
  await assert.rejects(
    () =>
      menuApi.create({ name: 'Ayam Spesial', category: 'Makanan', price: 15000, stokDada: -1 }),
    /Stok ayam dada harus berupa bilangan bulat minimal 0/
  );

  const created = await menuApi.create({
    name: 'Ayam Spesial',
    category: 'Makanan',
    price: 15000,
    stokDada: '5',
    stokSayap: 2,
  });
  assert.equal(created.stokDada, 5);
  assert.equal(created.stokSayap, 2);
  assert.equal(created.stokPahaBawah, 0);

  const updated = await menuApi.update(created.id, { stokPahaBawah: 7 });
  assert.equal(updated.stokPahaBawah, 7);
  assert.equal(updated.stokDada, 5);
});

test('orderApi.create mewajibkan bagian ayam, memvalidasi stok, lalu mengurangi stok hanya saat pesanan berhasil', async () => {
  const menu = await menuApi.create({
    name: 'Ayam Uji Stok',
    category: 'Makanan',
    price: 15000,
    stokDada: 3,
    stokSayap: 1,
  });
  const base = { menuId: menu.id, name: menu.name, price: menu.price };

  await assert.rejects(
    () => orderApi.create({ customerName: 'Budi', items: [{ ...base, qty: 1 }] }),
    /Pilih bagian ayam/
  );

  await assert.rejects(
    () =>
      orderApi.create({
        customerName: 'Budi',
        items: [{ ...base, qty: 2, options: { chickenPart: 'sayap' } }],
      }),
    /Stok ayam sayap .* tidak mencukupi\. Stok tersedia 1, sedangkan pesanan membutuhkan 2/
  );

  // Dua baris dengan opsi berbeda tetapi bagian ayam sama dihitung bersama.
  await assert.rejects(
    () =>
      orderApi.create({
        customerName: 'Budi',
        items: [
          { ...base, qty: 2, options: { chickenPart: 'dada', timun: 'ya' } },
          { ...base, qty: 2, options: { chickenPart: 'dada', timun: 'tidak' } },
        ],
      }),
    /membutuhkan 4/
  );

  let current = (await menuApi.list()).find((m) => m.id === menu.id);
  assert.equal(current.stokDada, 3, 'stok tidak boleh berkurang saat pesanan ditolak');

  const order = await orderApi.create({
    customerName: 'Budi',
    items: [
      { ...base, qty: 2, cartKey: 'ui-only', options: { chickenPart: 'dada', timun: 'ya' } },
    ],
  });
  assert.equal(order.items[0].cartKey, undefined, 'cartKey tidak ikut tersimpan');
  assert.equal(order.items[0].options.chickenPart, 'dada');

  current = (await menuApi.list()).find((m) => m.id === menu.id);
  assert.equal(current.stokDada, 1);
  assert.equal(current.stokSayap, 1);
});

test('orderApi.create menolak menu yang tidak tersedia dan menu non-ayam tidak membutuhkan stok', async () => {
  const drink = await menuApi.create({ name: 'Es Uji Coba', category: 'Minuman', price: 5000 });
  const order = await orderApi.create({
    customerName: 'Rina',
    items: [{ menuId: drink.id, name: drink.name, price: drink.price, qty: 2 }],
  });
  assert.equal(order.totalAmount, 10000);

  await menuApi.update(drink.id, { available: false });
  await assert.rejects(
    () =>
      orderApi.create({
        customerName: 'Rina',
        items: [{ menuId: drink.id, name: drink.name, price: drink.price, qty: 1 }],
      }),
    /sedang tidak tersedia/
  );
});

test('menu Makanan tanpa kata ayam/chicken memakai stok umum dan stok berkurang saat pesanan dibuat', async () => {
  const menu = await menuApi.create({
    name: 'Dori Katsu',
    category: 'Makanan',
    price: 18000,
    stokUmum: '2',
  });
  assert.equal(menu.stokUmum, 2);

  const item = { menuId: menu.id, name: menu.name, price: menu.price, qty: 3 };
  await assert.rejects(
    () => orderApi.create({ customerName: 'Budi', items: [item] }),
    /Stok menu untuk Dori Katsu tidak mencukupi/
  );
  assert.equal((await menuApi.list()).find((entry) => entry.id === menu.id).stokUmum, 2);

  await orderApi.create({ customerName: 'Budi', items: [{ ...item, qty: 1 }] });
  assert.equal((await menuApi.list()).find((entry) => entry.id === menu.id).stokUmum, 1);
});

test('reportApi.getDashboardAnalytics menghitung KPI, tren 7 hari, menu, dan jam ramai dari transaksi valid', async () => {
  const analytics = await reportApi.getDashboardAnalytics();

  assert.equal(analytics.period.startDate <= analytics.period.endDate, true);
  assert.equal(analytics.metrics.totalTransactions, 6);
  assert.equal(analytics.metrics.validTransactions, 6);
  assert.equal(analytics.metrics.cancelledTransactions, 0);
  assert.equal(analytics.metrics.netRevenue, 259000);
  assert.equal(analytics.metrics.averageOrderValue, 43167);
  assert.equal(analytics.metrics.cancellationRate, 0);
  assert.equal(analytics.dailyRevenue.length, 7);
  assert.equal(analytics.dailyRevenue.reduce((total, day) => total + day.revenue, 0), 259000);
  assert.equal(analytics.topMenus[0].name, 'Paket Geprek Komplit + Es Teh');
  assert.equal(analytics.topMenus[0].revenue, 76000);
  assert.ok(analytics.metrics.peakHour);
  assert.ok(analytics.insights.some((insight) => insight.includes('WIB')));
});

test('reportApi menyimpan dan memuat ulang pengaturan modal pada mock mode', async () => {
  const menus = await menuApi.list();
  const saved = await reportApi.saveFinanceSettings({
    initialCapital: 1000000,
    monthlyOperatingCost: 250000,
    menuCosts: menus.map((menu, index) => ({
      menuId: menu.id,
      unitCost: index === 0 ? 8000 : null,
    })),
  });

  assert.equal(saved.settings.initialCapital, 1000000);
  assert.equal(saved.settings.monthlyOperatingCost, 250000);
  assert.equal(saved.menus.find((menu) => menu.id === menus[0].id).unitCost, 8000);
  assert.equal(globalThis.localStorage.getItem(STORAGE_KEYS.FINANCE) !== null, true);

  const loaded = await reportApi.getFinanceReport();
  assert.equal(loaded.settings.initialCapital, 1000000);
  assert.equal(loaded.menus.find((menu) => menu.id === menus[0].id).unitCost, 8000);
});
