import { CHICKEN_PARTS } from '../constants/domain.js';
import {
  getChickenPart,
  isChickenMenu,
  isGeneralStockMenu,
  normalizeMenuStock,
  normalizeStockValue,
} from '../utils/chicken.js';
import { calculateOrderTotals } from '../utils/format.js';
import { JWT_TTL_SECONDS, createJwt, parseJwt, verifyJwt } from '../utils/jwt.js';
import {
  validateCustomerOrderInput,
  validateLoginInput,
  validateMenuInput,
  validateTrackCode,
} from '../utils/validation.js';
import { SEED_MENUS, SEED_ORDERS } from './seedData.js';
import { analyticsSnapshot } from '../data-science/analyticsSnapshot.js';
import {
  STORAGE_KEYS,
  clearAllSessionStores,
  clearLegacyLocalSession,
  getSessionStore,
  loadStore,
  saveStore,
} from './storage.js';

export { STORAGE_KEYS };

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const USE_MOCK = !API_BASE_URL;

// Ambil dan normalisasi hanya field stok ayam yang dikirim (undefined = tidak diubah).
function pickStockFields(source = {}) {
  const picked = {};
  if (source.stokUmum !== undefined) {
    picked.stokUmum = normalizeStockValue(source.stokUmum, 'Stok menu');
  }
  for (const part of CHICKEN_PARTS) {
    if (source[part.stockField] !== undefined) {
      picked[part.stockField] = normalizeStockValue(
        source[part.stockField],
        `Stok ayam ${part.label.toLowerCase()}`
      );
    }
  }
  return picked;
}

function saveJwtSession(token, userFallback = null) {
  const parsed = parseJwt(token);
  const payload = parsed?.payload || {};
  const user = userFallback || {
    name: payload.name || 'Pemilik Warung Mak Nyus',
    email: payload.email || 'pemilik@maknyus.id',
    role: payload.role || 'owner',
  };
  const iat = payload.iat || Math.floor(Date.now() / 1000);
  const exp = payload.exp || iat + JWT_TTL_SECONDS;
  const session = {
    token,
    user,
    iat,
    exp,
    expiresAt: exp * 1000,
  };
  try {
    const store = getSessionStore();
    if (store) {
      store.setItem(STORAGE_KEYS.JWT_TOKEN, token);
      store.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota or SSR access errors.
  }
  return session;
}

async function request(path, options = {}) {
  const session = authApi.getSession();
  const headers = {
    'Content-Type': 'application/json',
    ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
    ...options.headers,
  };
  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.message || `Permintaan gagal (${res.status})`);
    if (data.errors) error.errors = data.errors;
    throw error;
  }
  return data;
}

export const isMockMode = USE_MOCK;

export const authApi = {
  verifyToken(token, nowMs = Date.now()) {
    return verifyJwt(token, { nowMs, verifySignature: USE_MOCK });
  },

  getSession(nowMs = Date.now()) {
    try {
      const store = getSessionStore();
      if (!store) return null;

      if (typeof sessionStorage !== 'undefined' && store === sessionStorage) {
        clearLegacyLocalSession();
      }

      const rawToken = store.getItem(STORAGE_KEYS.JWT_TOKEN);
      const rawSession = store.getItem(STORAGE_KEYS.SESSION);
      const parsedSession = rawSession ? JSON.parse(rawSession) : null;
      const candidateToken = rawToken || parsedSession?.token || '';

      if (!candidateToken) {
        if (rawSession) this.logout();
        return null;
      }

      const check = this.verifyToken(candidateToken, nowMs);
      if (!check.valid) {
        this.logout();
        return null;
      }

      const payload = check.payload;
      const user = parsedSession?.user || {
        name: payload.name || 'Pemilik Warung Mak Nyus',
        email: payload.email || 'pemilik@maknyus.id',
        role: payload.role || 'owner',
      };

      return {
        token: candidateToken,
        user,
        iat: payload.iat,
        exp: payload.exp,
        expiresAt: payload.exp * 1000,
        remainingSeconds: check.remainingSeconds,
      };
    } catch {
      this.logout();
      return null;
    }
  },

  async login(email, password, { ttlSeconds = JWT_TTL_SECONDS, nowMs = Date.now() } = {}) {
    const validation = validateLoginInput({ email, password });
    if (!validation.valid) {
      const err = new Error(validation.message);
      err.errors = validation.errors;
      throw err;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!USE_MOCK) {
      const data = await request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const parsedBackend = data?.token ? parseJwt(data.token) : null;
      const hasValidExp = Number.isFinite(Number(parsedBackend?.payload?.exp));
      const backendToken =
        parsedBackend && hasValidExp
          ? data.token
          : createJwt(
              {
                sub: data?.user?.id || parsedBackend?.payload?.sub || 'owner-1',
                email: data?.user?.email || parsedBackend?.payload?.email || cleanEmail,
                name: data?.user?.name || parsedBackend?.payload?.name || 'Pemilik Warung Mak Nyus',
                role: data?.user?.role || parsedBackend?.payload?.role || 'owner',
              },
              { ttlSeconds, nowMs }
            );
      return saveJwtSession(backendToken, data?.user);
    }

    // shortcut: kredensial demo lokal untuk pengujian MVP, menggunakan JWT HS256 dengan limit 1 hari (86400 detik)
    if (cleanEmail === 'pemilik@maknyus.id' && password === 'maknyus2026') {
      const user = {
        name: 'Pemilik Warung Mak Nyus',
        email: 'pemilik@maknyus.id',
        role: 'owner',
      };
      const token = createJwt({ sub: 'owner-1', ...user }, { ttlSeconds, nowMs });
      return saveJwtSession(token, user);
    }

    throw new Error('Email atau kata sandi salah. Periksa kembali akun pemilik Anda.');
  },

  logout() {
    clearAllSessionStores();
  },
};

export const menuApi = {
  async list() {
    if (!USE_MOCK) {
      const menus = await request('/menus');
      return Array.isArray(menus) ? menus.map(normalizeMenuStock) : menus;
    }
    return loadStore(STORAGE_KEYS.MENUS, SEED_MENUS).map(normalizeMenuStock);
  },

  async create(payload) {
    const validation = validateMenuInput(payload, { isPartial: false });
    if (!validation.valid) {
      const err = new Error(validation.message);
      err.errors = validation.errors;
      throw err;
    }

    const name = payload.name.trim();
    const price = Number(payload.price);
    const stock = pickStockFields(payload);

    if (!USE_MOCK) {
      return request('/menus', {
        method: 'POST',
        body: JSON.stringify({ ...payload, ...stock }),
      });
    }
    const menus = loadStore(STORAGE_KEYS.MENUS, SEED_MENUS);
    const created = normalizeMenuStock({
      id: `m-${Date.now()}`,
      name,
      category: payload.category || 'Makanan',
      price,
      available: payload.available ?? true,
      description: payload.description?.trim() || '',
      ...stock,
    });
    const next = [created, ...menus];
    saveStore(STORAGE_KEYS.MENUS, next);
    return created;
  },

  async update(id, patch) {
    const validation = validateMenuInput(patch, { isPartial: true });
    if (!validation.valid) {
      const err = new Error(validation.message);
      err.errors = validation.errors;
      throw err;
    }

    const normalizedPatch = { ...patch, ...pickStockFields(patch) };

    if (!USE_MOCK) {
      return request(`/menus/${id}`, { method: 'PUT', body: JSON.stringify(normalizedPatch) });
    }
    const menus = loadStore(STORAGE_KEYS.MENUS, SEED_MENUS);
    const next = menus.map((m) =>
      m.id === id
        ? normalizeMenuStock({
            ...m,
            ...normalizedPatch,
            name: patch.name !== undefined ? patch.name.trim() : m.name,
            description: patch.description !== undefined ? patch.description.trim() : m.description,
            price: patch.price !== undefined ? Number(patch.price) : m.price,
          })
        : m
    );
    saveStore(STORAGE_KEYS.MENUS, next);
    return next.find((m) => m.id === id);
  },

  async remove(id) {
    if (!USE_MOCK) {
      return request(`/menus/${id}`, { method: 'DELETE' });
    }
    const menus = loadStore(STORAGE_KEYS.MENUS, SEED_MENUS);
    saveStore(
      STORAGE_KEYS.MENUS,
      menus.filter((m) => m.id !== id)
    );
    return { ok: true };
  },
};

export const orderApi = {
  async list() {
    if (!USE_MOCK) return request('/orders');
    const orders = loadStore(STORAGE_KEYS.ORDERS, SEED_ORDERS);
    return orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  },

  async getByCode(code) {
    const validation = validateTrackCode(code);
    if (!validation.valid) {
      const err = new Error(validation.message);
      err.errors = validation.errors;
      throw err;
    }
    const clean = validation.normalizedCode;
    if (!USE_MOCK) return request(`/orders/code/${encodeURIComponent(clean)}`);
    const orders = loadStore(STORAGE_KEYS.ORDERS, SEED_ORDERS);
    const found = orders.find((o) => o.code.toUpperCase() === clean);
    if (!found) throw new Error(`Pesanan dengan kode ${clean} tidak ditemukan.`);
    return found;
  },

  async create({ customerName, customerPhone = '', notes = '', items }) {
    const validation = validateCustomerOrderInput({ customerName, customerPhone, notes, items });
    if (!validation.valid) {
      const err = new Error(validation.message);
      err.errors = validation.errors;
      throw err;
    }

    // cartKey hanya dipakai di sisi UI untuk membedakan baris kustomisasi, tidak dikirim ke API.
    const cleanItems = items.map(({ cartKey: _cartKey, ...item }) => item);
    const { items: normalizedItems, totalItems, totalAmount } = calculateOrderTotals(cleanItems);

    if (!USE_MOCK) {
      // Backend wajib memvalidasi dan mengurangi stok ayam secara transaksional di POST /orders.
      return request('/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerName: customerName.trim(),
          ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
          notes: notes.trim(),
          items: normalizedItems,
          totalItems,
          totalAmount,
        }),
      });
    }

    const menus = loadStore(STORAGE_KEYS.MENUS, SEED_MENUS).map(normalizeMenuStock);
    const requestedStock = new Map();

    // Periksa menu, status ketersediaan, dan bagian ayam untuk setiap item.
    for (const item of normalizedItems) {
      const menu = menus.find((entry) => String(entry.id) === String(item.menuId));
      if (!menu) {
        throw new Error(`Menu ${item.name || ''} tidak ditemukan. Muat ulang halaman dan coba lagi.`);
      }
      if (!menu.available) {
        throw new Error(`Menu ${menu.name} sedang tidak tersedia.`);
      }

      if (isChickenMenu(menu)) {
        const part = getChickenPart(item.options?.chickenPart);
        if (!part) {
          throw new Error(`Pilih bagian ayam untuk menu ${menu.name}.`);
        }

        const key = `${menu.id}::${part.stockField}`;
        const current = requestedStock.get(key) || {
          menuId: menu.id,
          field: part.stockField,
          label: part.label.toLowerCase(),
          qty: 0,
        };
        current.qty += item.qty;
        requestedStock.set(key, current);
      } else if (isGeneralStockMenu(menu)) {
        const key = `${menu.id}::stokUmum`;
        const current = requestedStock.get(key) || {
          menuId: menu.id,
          field: 'stokUmum',
          label: 'menu',
          qty: 0,
        };
        current.qty += item.qty;
        requestedStock.set(key, current);
      }
    }

    for (const need of requestedStock.values()) {
      const menu = menus.find((entry) => entry.id === need.menuId);
      const availableStock = Number(menu?.[need.field]) || 0;
      if (need.qty > availableStock) {
        const stockLabel = need.label === 'menu' ? 'Stok menu' : `Stok ayam ${need.label}`;
        throw new Error(`${stockLabel} untuk ${menu.name} tidak mencukupi. ` +
          `Stok tersedia ${availableStock}, sedangkan pesanan membutuhkan ${need.qty}.`);
      }
    }

    // Kurangi stok hanya setelah seluruh item lolos validasi.
    const updatedMenus = menus.map((menu) => {
      const updated = { ...menu };
      for (const need of requestedStock.values()) {
        if (need.menuId === menu.id) {
          updated[need.field] = Number(updated[need.field] || 0) - need.qty;
        }
      }
      return updated;
    });

    const orders = loadStore(STORAGE_KEYS.ORDERS, SEED_ORDERS);
    const nextNum = 1001 + orders.length;
    const created = {
      id: `ord-${Date.now()}`,
      code: `PK-${nextNum}`,
      customerName: customerName.trim(),
      ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
      notes: notes.trim(),
      status: 'Menunggu',
      createdAt: new Date().toISOString(),
      items: normalizedItems,
      totalItems,
      totalAmount,
    };

    // Simpan stok dan pesanan. Jika penyimpanan pesanan gagal, kembalikan stok awal.
    saveStore(STORAGE_KEYS.MENUS, updatedMenus);
    try {
      saveStore(STORAGE_KEYS.ORDERS, [created, ...orders]);
    } catch (error) {
      saveStore(STORAGE_KEYS.MENUS, menus);
      throw error;
    }

    return created;
  },

  async aiDraft(text) {
    if (!USE_MOCK) {
      return request('/orders/ai-draft', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
    }

    const cleanText = String(text || '').trim();
    if (!cleanText) throw new Error('Teks pesanan wajib diisi.');
    const menus = loadStore(STORAGE_KEYS.MENUS, SEED_MENUS);
    const items = [];
    const lowerText = cleanText.toLowerCase();
    const aliases = {
      'Nasi Ayam Goreng Kremes': ['kremes', 'keremes', 'goreng kremes', 'ayam kremes'],
      'Nasi Ayam Goreng Bawang Putih': ['bawang putih', 'bawangputih', 'goreng bawang'],
      'Nasi Ayam Bakar Kalasan': ['ayam bakar', 'bakar kalasan', 'ayam bakar kalasan'],
      'Nasi Chicken Katsu': ['chicken katsu', 'ayam katsu', 'katsu ayam'],
      'Nasi Ayam Bumbu Madura': ['bumbu madura', 'ayam madura', 'madura'],
      'Nasi Dori Katsu': ['dori katsu', 'ikan dori', 'dori'],
    };
    for (const menu of menus) {
      if (!menu.available) continue;
      const menuAliases = aliases[menu.name] || [menu.name];
      const matchedAlias = menuAliases.find((alias) => lowerText.includes(alias.toLowerCase()));
      if (!matchedAlias) continue;

      const escapedAlias = matchedAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const before = lowerText.match(new RegExp(`(\\d{1,2})\\s*(?:x\\s*)?${escapedAlias}`, 'i'));
      const after = lowerText.match(new RegExp(`${escapedAlias}\\s*(?:sebanyak\\s*)?(\\d{1,2})`, 'i'));
      const qty = Math.max(1, Number(before?.[1] || after?.[1] || 1));

      const options = {};
      if (isChickenMenu(menu)) {
        if (/paha atas|paha-atas/.test(lowerText)) options.chickenPart = 'pahaAtas';
        else if (/paha bawah|paha-bawah/.test(lowerText)) options.chickenPart = 'pahaBawah';
        else if (/sayap/.test(lowerText)) options.chickenPart = 'sayap';
        else options.chickenPart = 'dada';
      }
      if (/daun jeruk|daun-jeruk/.test(lowerText)) options.jenisNasi = 'daun-jeruk';
      if (/nasi putih|putih semua/.test(lowerText)) options.jenisNasi = 'putih';
      if (/ga\\s*dicetak|gadicetak|tidak dicetak|jangan dicetak/.test(lowerText)) options.nasiDicetak = 'tidak';
      else if (/nasi dicetak|nasinya dicetak|dicetak semua/.test(lowerText)) options.nasiDicetak = 'ya';
      if (/tidak pakai timun|ga pakai timun/.test(lowerText)) options.timun = 'tidak';
      else if (/pakai timun/.test(lowerText)) options.timun = 'ya';

      items.push({
        menuId: menu.id,
        name: menu.name,
        price: menu.price,
        qty,
        subtotal: menu.price * qty,
        options: Object.keys(options).length ? options : undefined,
      });
    }
    if (!items.length) throw new Error('Mode demo belum menemukan nama menu pada teks pesanan.');
    return {
      customerName: '',
      notes: cleanText,
      items,
      totalItems: items.reduce((total, item) => total + item.qty, 0),
      totalAmount: items.reduce((total, item) => total + item.subtotal, 0),
      source: 'rules',
    };
  },

  async aiCreate(text, { customerName = '', customerPhone = '', notes = '' } = {}) {
    if (!USE_MOCK) {
      return request('/orders/ai-create', {
        method: 'POST',
        body: JSON.stringify({ text, customerName, customerPhone, notes }),
      });
    }
    const draft = await orderApi.aiDraft(text);
    return orderApi.create({
      customerName: String(customerName || draft.customerName || 'Pelanggan').trim(),
      customerPhone,
      notes: String(notes || draft.notes || '').trim(),
      items: draft.items,
    });
  },

  async updateStatus(id, status) {
    if (!USE_MOCK) {
      return request(`/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
    }
    const orders = loadStore(STORAGE_KEYS.ORDERS, SEED_ORDERS);
    const next = orders.map((o) => (o.id === id ? { ...o, status } : o));
    saveStore(STORAGE_KEYS.ORDERS, next);
    return next.find((o) => o.id === id);
  },
};

export const reportApi = {
  async getFinanceReport() {
    if (!USE_MOCK) return request('/reports/finance');

    const saved = loadStore(STORAGE_KEYS.FINANCE, {
      initialCapital: 0,
      monthlyOperatingCost: 0,
    });
    const orders = await orderApi.list();
    const validOrders = orders.filter((order) => order.status !== 'Dibatalkan');
    const totalRevenue = validOrders.reduce((total, order) => total + order.totalAmount, 0);
    const dates = validOrders.map((order) => order.createdAt.slice(0, 10)).sort();
    const startDate = dates[0] || '';
    const endDate = dates.at(-1) || '';
    const observedDays = startDate
      ? Math.floor((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000) + 1
      : 0;
    const estimatedMonthlyRevenue = observedDays ? Math.round((totalRevenue / observedDays) * 30) : 0;
    const estimatedMonthlyProfit = estimatedMonthlyRevenue - Number(saved.monthlyOperatingCost || 0);
    const initialCapital = Number(saved.initialCapital || 0);
    let forecastStatus = 'needs-capital';
    if (initialCapital > 0 && observedDays < 90) forecastStatus = 'insufficient-history';
    else if (initialCapital > 0 && estimatedMonthlyProfit !== null && estimatedMonthlyProfit <= 0) {
      forecastStatus = 'not-profitable';
    } else if (initialCapital > 0 && estimatedMonthlyProfit > 0) forecastStatus = 'estimated';

    return {
      settings: {
        initialCapital,
        monthlyOperatingCost: Number(saved.monthlyOperatingCost || 0),
      },
      period: { startDate, endDate, observedDays },
      metrics: {
        revenue: totalRevenue,
        estimatedMonthlyRevenue,
        estimatedMonthlyProfit,
        estimatedMonthsToBreakEven: forecastStatus === 'estimated'
          ? Number((initialCapital / estimatedMonthlyProfit).toFixed(1))
          : null,
      },
      forecastStatus,
    };
  },

  async saveFinanceSettings(payload) {
    if (!USE_MOCK) {
      return request('/reports/finance', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    }
    saveStore(STORAGE_KEYS.FINANCE, {
      initialCapital: Number(payload.initialCapital),
      monthlyOperatingCost: Number(payload.monthlyOperatingCost),
    });
    return reportApi.getFinanceReport();
  },

  async getMenuRecommendations() {
    if (!USE_MOCK) return request('/reports/menu-recommendations');
    const analytics = await reportApi.getDashboardAnalytics();
    const topMenus = analytics.topMenus;
    return {
      summary: topMenus.length
        ? `${topMenus[0].name} paling sering dipesan.`
        : 'Belum ada transaksi untuk menyusun rekomendasi menu.',
      recommendations: topMenus.slice(0, 3).map((menu) => (
        `Pantau ketersediaan ${menu.name}; tercatat ${menu.qty} porsi terjual.`
      )),
      menus: topMenus,
      source: 'rules',
    };
  },

  async getNoteReminders() {
    if (!USE_MOCK) return request('/reports/note-reminders');
    const orders = await orderApi.list();
    const now = new Date();
    const key = (date) => date.toISOString().slice(0, 10);
    const yesterday = key(new Date(now.getTime() - 86400000));
    const lastWeek = key(new Date(now.getTime() - 7 * 86400000));
    const getNotes = (date) => orders
      .filter((order) => key(new Date(order.createdAt)) === date)
      .map((order) => order.notes)
      .filter(Boolean);
    const yesterdayNotes = getNotes(yesterday);
    const lastWeekNotes = getNotes(lastWeek);
    return {
      summary: yesterdayNotes.length
        ? `Kemarin ada ${yesterdayNotes.length} pesanan dengan catatan.`
        : 'Kemarin tidak ada catatan pelanggan.',
      reminders: [...new Set(lastWeekNotes)].map((note) => `Catatan pada hari yang sama minggu lalu: ${note}`),
      source: 'rules',
    };
  },

  async runSalesForecast() {
    if (!USE_MOCK) {
      return request('/reports/forecast/run', { method: 'POST' });
    }
    return reportApi.getSalesForecast();
  },

  async getSalesForecast() {
    if (!USE_MOCK) return request('/reports/forecast');
    return {
      period: { startDate: '2026-11-02', endDate: '2026-12-01', days: 30 },
      split: { trainDays: 16, testDays: 7, method: 'chronological split, latest 7 days as test' },
      models: {
        naive_lag_7: { mae: 110142.857, rmse: 138150.539, mape: 25.4067 },
        ridge_regression: { mae: 67651.602, rmse: 80600.664, mape: 15.2636 },
      },
      chosenModel: 'ridge-regression',
      testResults: [],
      forecast: [
        { date: '2026-12-02', revenue: 475279 },
        { date: '2026-12-03', revenue: 521962 },
        { date: '2026-12-04', revenue: 541681 },
        { date: '2026-12-05', revenue: 550081 },
        { date: '2026-12-06', revenue: 524117 },
        { date: '2026-12-07', revenue: 473888 },
        { date: '2026-12-08', revenue: 459874 },
      ],
      topMenus: [],
      disclaimer: 'Perkiraan berbasis data historis; bukan kepastian penjualan.',
    };
  },

  async getAiHistory(limit = 20) {
    if (!USE_MOCK) return request(`/reports/ai/history?limit=${encodeURIComponent(limit)}`);
    return [];
  },

  async classifyIntent(text) {
    if (!USE_MOCK) {
      return request('/reports/ai/intent', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
    }
    const lower = String(text || '').toLowerCase();
    let intent = 'di_luar_konteks';
    if (/pesan|beli|tambah|keranjang/.test(lower)) intent = 'pemesanan';
    else if (/harga|menu|stok|tersedia/.test(lower)) intent = 'produk';
    else if (/komplain|keluhan|lambat|salah|tidak sesuai/.test(lower)) intent = 'keluhan';
    return {
      text,
      classification: { intent, confidence: 0.75, scores: {} },
      evaluation: { testSamples: 0, accuracy: null, confusionMatrix: {} },
      model: 'naive-bayes-local',
    };
  },

  async chat(question) {
    if (!USE_MOCK) {
      return request('/reports/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
    }
    return {
      answer: 'Chatbot berbasis data menu aktif saat backend terhubung. Mode demo tidak memiliki akses ke basis pengetahuan warung.',
      sources: [],
      source: 'demo',
    };
  },

  async customerChat(question) {
    if (!USE_MOCK) {
      return request('/orders/chat', {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
    }
    return {
      answer: 'Tanya tentang menu, harga, ketersediaan, cara memesan, atau pelacakan pesanan. Backend perlu terhubung untuk mencari informasi menu terbaru.',
      sources: [],
      source: 'demo',
    };
  },

  async getDataScienceAnalytics() {
    if (!USE_MOCK) return request('/reports/data-science');
    return analyticsSnapshot;
  },

  async getDashboardAnalytics() {
    if (!USE_MOCK) return request('/reports/analytics');

    const orders = await orderApi.list();
    const today = new Date();
    const endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const startDate = new Date(endDate);
    startDate.setUTCDate(startDate.getUTCDate() - 6);
    const toDateKey = (date) => date.toISOString().slice(0, 10);
    const periodStart = toDateKey(startDate);
    const periodEnd = toDateKey(endDate);
    const periodOrders = orders.filter((order) => {
      const date = order.createdAt.slice(0, 10);
      return date >= periodStart && date <= periodEnd;
    });
    const validOrders = periodOrders.filter((order) => order.status !== 'Dibatalkan');
    const cancelledTransactions = periodOrders.length - validOrders.length;
    const netRevenue = validOrders.reduce((sum, order) => sum + order.totalAmount, 0);

    const menuMap = new Map();
    const hourMap = new Map();
    for (const order of validOrders) {
      const hour = (new Date(order.createdAt).getUTCHours() + 7) % 24;
      hourMap.set(hour, (hourMap.get(hour) || 0) + 1);
      for (const item of order.items) {
        const current = menuMap.get(item.name) || { name: item.name, qty: 0, revenue: 0 };
        current.qty += item.qty;
        current.revenue += item.subtotal;
        menuMap.set(item.name, current);
      }
    }

    const topMenus = [...menuMap.values()]
      .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty)
      .slice(0, 5);
    const peakEntry = [...hourMap.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    const cancellationRate = periodOrders.length
      ? Math.round((cancelledTransactions / periodOrders.length) * 1000) / 10
      : 0;
    const dailyMap = new Map();
    for (let offset = 6; offset >= 0; offset -= 1) {
      const day = new Date(endDate);
      day.setUTCDate(day.getUTCDate() - offset);
      const date = toDateKey(day);
      dailyMap.set(date, { date, revenue: 0 });
    }
    for (const order of validOrders) {
      const date = order.createdAt.slice(0, 10);
      const entry = dailyMap.get(date);
      if (entry) entry.revenue += order.totalAmount;
    }

    const insights = [];
    if (topMenus[0]) {
      insights.push(
        `${topMenus[0].name} mencatat pendapatan tertinggi sebesar Rp${topMenus[0].revenue.toLocaleString('id-ID')} dari ${topMenus[0].qty} porsi.`
      );
    }
    if (cancellationRate > 0) {
      insights.push(
        `${cancelledTransactions} dari ${periodOrders.length} pesanan dibatalkan (${cancellationRate}%).`
      );
    } else if (periodOrders.length > 0) {
      insights.push(`Tidak ada pesanan yang dibatalkan dari ${periodOrders.length} pesanan dalam periode ini.`);
    }
    if (peakEntry) {
      insights.push(
        `Pukul ${String(peakEntry[0]).padStart(2, '0')}:00 WIB mencatat jumlah pesanan valid tertinggi, yaitu ${peakEntry[1]} pesanan.`
      );
    }
    if (periodOrders.length === 0) {
      insights.push('Belum ada transaksi dalam 7 hari terakhir. Insight akan muncul setelah pesanan mulai tercatat.');
    }

    return {
      period: { startDate: periodStart, endDate: periodEnd },
      metrics: {
        netRevenue,
        validTransactions: validOrders.length,
        totalTransactions: periodOrders.length,
        cancelledTransactions,
        averageOrderValue: validOrders.length ? Math.round(netRevenue / validOrders.length) : 0,
        cancellationRate,
        peakHour: peakEntry ? `${String(peakEntry[0]).padStart(2, '0')}:00` : null,
        peakHourOrders: peakEntry?.[1] || 0,
      },
      dailyRevenue: [...dailyMap.values()],
      topMenus,
      insights,
    };
  },

  async getDashboardSummary() {
    if (!USE_MOCK) return request('/reports/summary');
    const orders = await orderApi.list();
    const validOrders = orders.filter((o) => o.status !== 'Dibatalkan');
    const totalRevenue = validOrders.reduce((sum, o) => sum + o.totalAmount, 0);
    const totalTransactions = validOrders.length;
    const activeOrders = orders.filter((o) => o.status === 'Menunggu' || o.status === 'Diproses').length;

    const menuCounts = new Map();
    for (const order of validOrders) {
      for (const item of order.items) {
        const current = menuCounts.get(item.name) || { name: item.name, qty: 0, revenue: 0 };
        current.qty += item.qty;
        current.revenue += item.subtotal;
        menuCounts.set(item.name, current);
      }
    }

    const topMenus = [...menuCounts.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);

    const dailyMap = new Map();
    for (let i = 4; i >= 0; i -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      dailyMap.set(key, { date: key, revenue: 0, count: 0 });
    }
    for (const order of validOrders) {
      const key = order.createdAt.slice(0, 10);
      if (dailyMap.has(key)) {
        const entry = dailyMap.get(key);
        entry.revenue += order.totalAmount;
        entry.count += 1;
      }
    }

    return {
      totalRevenue,
      totalTransactions,
      activeOrders,
      topMenus,
      dailySales: [...dailyMap.values()],
    };
  },

  async getAiInsights({ simulateError = false } = {}) {
    if (simulateError) {
      throw new Error('Layanan AI sedang tidak tersedia. Menampilkan ringkasan statistik standar.');
    }
    if (!USE_MOCK) return request('/reports/ai/insights');
    const analytics = await reportApi.getDashboardAnalytics();
    const { metrics, period } = analytics;
    if (metrics.totalTransactions === 0) {
      return {
        summary: 'Belum ada transaksi dalam 7 hari terakhir.',
        recommendations: analytics.insights,
      };
    }
    return {
      summary: `Pada periode ${periodStart} s.d. ${periodEnd} tercatat ${metrics.validTransactions} transaksi valid dengan pendapatan bersih Rp${metrics.netRevenue.toLocaleString('id-ID')}.`,
      recommendations: analytics.insights,
    };
  },
};
