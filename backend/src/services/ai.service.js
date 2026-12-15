import pool from '../config/database.js';
import { HttpError } from '../utils/http-error.js';

const DEFAULT_MODEL = 'gemini-2.0-flash';
const LOW_STOCK_THRESHOLD = Math.max(1, Number(process.env.LOW_STOCK_THRESHOLD || 5));

function getAiServiceUrl() {
  if (process.env.DISABLE_FLASK_AI === '1') return '';
  return String(process.env.AI_SERVICE_URL || 'http://127.0.0.1:5001').replace(/\/$/, '');
}

export async function callFlaskAiService(endpoint, { method = 'POST', body } = {}) {
  const baseUrl = getAiServiceUrl();
  if (!baseUrl) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export async function saveAiHistory(service, inputText, output, source, sourceDetail = '') {
  try {
    await pool.execute(
      `INSERT INTO ai_history (service, source, source_detail, input_text, output_json)
       VALUES (?, ?, ?, ?, ?)`,
      [service, source, String(sourceDetail || '').slice(0, 255), String(inputText || '').slice(0, 5000), JSON.stringify(output)]
    );
  } catch {
    // Riwayat tidak boleh menggagalkan layanan AI utama.
  }
}

export async function listAiHistory(limit = 20) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const [rows] = await pool.query(
    `SELECT id, service, source, source_detail, input_text, output_json, created_at
     FROM ai_history
     ORDER BY created_at DESC, id DESC
     LIMIT ?`,
    [safeLimit]
  );
  return rows.map((row) => ({
    id: Number(row.id),
    service: row.service,
    source: row.source,
    sourceDetail: row.source_detail,
    inputText: row.input_text || '',
    output: row.output_json || null,
    createdAt: row.created_at,
  }));
}

const INTENT_ROUTE_MAP = {
  produk: 'vector-rag-menu',
  pemesanan: 'order-guidance-flow',
  keluhan: 'complaint-escalation-flow',
  di_luar_konteks: 'out-of-context-guard',
};

const IN_DOMAIN_KEYWORDS = new Set([
  'menu', 'harga', 'ayam', 'nasi', 'kremes', 'bawang', 'kalasan', 'katsu', 'madura', 'dori',
  'pedas', 'pedes', 'kepedasan', 'sambal', 'tersedia', 'habis', 'deskripsi', 'minuman',
  'porsi', 'makanan', 'makan', 'enak', 'rekomendasi', 'pesan', 'beli', 'order', 'keranjang',
  'tambah', 'bungkus', 'takeaway', 'lacak', 'kode', 'pk', 'catatan', 'bayar', 'checkout',
  'lama', 'lambat', 'terlambat', 'salah', 'keliru', 'dingin', 'basi', 'kurang', 'komplain',
  'kecewa', 'keluhan', 'rusak', 'bocor', 'belum', 'sampai', 'antri', 'dada', 'paha', 'sayap',
  'timun', 'daun', 'jeruk', 'cetak', 'warung', 'mak', 'nyus',
]);

const INTENT_TRAINING = [
  ['menu apa yang tersedia hari ini', 'produk'],
  ['berapa harga nasi ayam goreng kremes', 'produk'],
  ['apakah nasi ayam bakar kalasan pedas', 'produk'],
  ['jelaskan deskripsi nasi chicken katsu', 'produk'],
  ['ayam bumbu madura harganya berapa', 'produk'],
  ['apakah dori katsu masih tersedia', 'produk'],
  ['menu makanan apa saja yang ada di warung', 'produk'],
  ['tingkat kepedasan ayam bumbu madura bagaimana', 'produk'],
  ['bagaimana cara pesan makanan di sini', 'pemesanan'],
  ['mau pesan dua nasi ayam goreng kremes', 'pemesanan'],
  ['cara lacak pesanan pakai kode pk', 'pemesanan'],
  ['mau beli nasi ayam bakar dibungkus', 'pemesanan'],
  ['tambah satu porsi chicken katsu ke keranjang', 'pemesanan'],
  ['pesanan saya kodenya pk-1002 statusnya apa', 'pemesanan'],
  ['bisa pesan pakai tempel teks pesanan', 'pemesanan'],
  ['cara isi catatan saat memesan', 'pemesanan'],
  ['pesanan saya lama sekali belum diproses', 'keluhan'],
  ['makanan yang datang salah tidak sesuai pesanan', 'keluhan'],
  ['kenapa pesanan saya terlambat datang', 'keluhan'],
  ['porsi ayamnya kurang dan sambalnya tumpah', 'keluhan'],
  ['komplain pesanan saya dingin dan keliru', 'keluhan'],
  ['kemasan bocor dan nasi kurang matang', 'keluhan'],
  ['kecewa pesanan tidak sesuai', 'keluhan'],
  ['bagaimana prakiraan cuaca jakarta hari ini', 'di_luar_konteks'],
  ['siapa presiden indonesia sekarang', 'di_luar_konteks'],
  ['berapa hasil pertandingan bola semalam', 'di_luar_konteks'],
  ['ceritakan lelucon lucu untuk saya', 'di_luar_konteks'],
  ['jelaskan rumus matematika persamaan kuadrat', 'di_luar_konteks'],
  ['siapa penulis novel laskar pelangi', 'di_luar_konteks'],
  ['bagaimana cara belajar pemrograman python', 'di_luar_konteks'],
  ['berapa harga bitcoin dan saham hari ini', 'di_luar_konteks'],
];

const INTENT_EVAL_DATA = [
  ['daftar menu yang siap dipesan hari ini apa saja', 'produk'],
  ['harga nasi ayam bumbu madura berapa ya', 'produk'],
  ['apakah ayam goreng kremes ini pedas atau tidak', 'produk'],
  ['deskripsi menu nasi ayam bakar kalasan dong', 'produk'],
  ['menu ayam bawang putih tersedia', 'produk'],
  ['berapa harga chicken katsu di warung ini', 'produk'],
  ['apakah nasi dori katsu sedang tersedia', 'produk'],
  ['menu mana yang pedas level tinggi', 'produk'],
  ['gimana langkah pesan menu lewat web ini', 'pemesanan'],
  ['saya mau beli 2 nasi ayam kremes paha atas', 'pemesanan'],
  ['dimana cek status kode pesanan PK-1024', 'pemesanan'],
  ['bisakah pesan dengan teks salin tempel', 'pemesanan'],
  ['cara menambahkan catatan tidak pakai timun', 'pemesanan'],
  ['mau order nasi daun jeruk dibungkus', 'pemesanan'],
  ['bagaimana proses konfirmasi pesanan pembeli', 'pemesanan'],
  ['kenapa pesanan saya sudah menunggu lama sekali', 'keluhan'],
  ['saya pesan dada tapi dikirim sayap pesanan salah', 'keluhan'],
  ['komplain kemasan makanan bocor saat diterima', 'keluhan'],
  ['makanan sudah dingin dan tidak sesuai catatan', 'keluhan'],
  ['order saya terlambat diproses hampir sejam', 'keluhan'],
  ['kecewa ada item yang kurang di bungkus', 'keluhan'],
  ['mau menyampaikan keluhan tentang pesanan barusan', 'keluhan'],
  ['apakah besok akan turun hujan di bandung', 'di_luar_konteks'],
  ['siapa nama menteri keuangan saat ini', 'di_luar_konteks'],
  ['skor akhir liga champions tadi malam berapa', 'di_luar_konteks'],
  ['tolong selesaikan soal integral matematika ini', 'di_luar_konteks'],
  ['apa ibukota negara jepang', 'di_luar_konteks'],
  ['tuliskan kode javascript untuk sorting array', 'di_luar_konteks'],
  ['berapa kurs dolar amerika terhadap rupiah hari ini', 'di_luar_konteks'],
  ['ceritakan sejarah kemerdekaan indonesia singkat', 'di_luar_konteks'],
  ['siapa pemenang piala dunia tahun 2022', 'di_luar_konteks'],
  ['rekomendasikan lagu pop barat yang populer', 'di_luar_konteks'],
  ['bagaimana cara memperbaiki error bluetooth di laptop', 'di_luar_konteks'],
  ['jelaskan hukum newton kedua dalam fisika', 'di_luar_konteks'],
  ['buatkan pantun jenaka empat baris', 'di_luar_konteks'],
  ['apa spesifikasi kamera iphone terbaru', 'di_luar_konteks'],
];

function intentTokens(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9\s]/gi, ' ').split(/\s+/).filter((token) => token.length >= 2);
}

function trainIntentModel() {
  const vocabulary = new Set();
  const documentCounts = {};
  const tokenCounts = {};
  for (const [text, label] of INTENT_TRAINING) {
    documentCounts[label] = (documentCounts[label] || 0) + 1;
    tokenCounts[label] ||= {};
    for (const token of intentTokens(text)) {
      vocabulary.add(token);
      tokenCounts[label][token] = (tokenCounts[label][token] || 0) + 1;
    }
  }
  return { vocabulary, documentCounts, tokenCounts, totalDocuments: INTENT_TRAINING.length };
}

const INTENT_MODEL = trainIntentModel();

export function classifyIntent(text) {
  const lower = String(text || '').toLowerCase();
  const tokens = intentTokens(lower);
  const hasDomainSignal = tokens.some((token) => IN_DOMAIN_KEYWORDS.has(token)) || /\bpk-\d+/i.test(lower);
  const labels = ['produk', 'pemesanan', 'keluhan', 'di_luar_konteks'];
  let best = 'di_luar_konteks';
  let bestScore = Number.NEGATIVE_INFINITY;
  const scores = {};

  for (const label of labels) {
    const documentCount = INTENT_MODEL.documentCounts[label] || 0;
    let score = Math.log(documentCount / INTENT_MODEL.totalDocuments);
    const tokenCount = INTENT_MODEL.tokenCounts[label] || {};
    const totalTokens = Object.values(tokenCount).reduce((sum, count) => sum + count, 0);
    for (const token of tokens) {
      const frequency = tokenCount[token] || 0;
      score += Math.log((frequency + 1) / (totalTokens + INTENT_MODEL.vocabulary.size));
    }
    scores[label] = score;
    if (score > bestScore) {
      bestScore = score;
      best = label;
    }
  }

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  let confidence = sorted[0] && sorted[1]
    ? Math.max(0, Math.min(1, 1 / (1 + Math.exp(sorted[1][1] - sorted[0][1]))))
    : 1;

  if (!hasDomainSignal) {
    best = 'di_luar_konteks';
    confidence = Math.max(confidence, 0.8);
  }

  return {
    intent: best,
    confidence: Number(confidence.toFixed(3)),
    routedFlow: INTENT_ROUTE_MAP[best],
    hasDomainSignal,
    scores,
  };
}

export function evaluateIntentClassifier() {
  const matrix = { produk: {}, pemesanan: {}, keluhan: {}, di_luar_konteks: {} };
  let correct = 0;
  const outOfContextCases = [];

  for (const [text, expected] of INTENT_EVAL_DATA) {
    const pred = classifyIntent(text);
    const predicted = pred.intent;
    matrix[expected][predicted] = (matrix[expected][predicted] || 0) + 1;
    const isCorrect = predicted === expected;
    if (isCorrect) correct += 1;
    if (expected === 'di_luar_konteks') {
      outOfContextCases.push({
        question: text,
        expected,
        predicted,
        confidence: pred.confidence,
        routedFlow: pred.routedFlow,
        passed: isCorrect && pred.routedFlow === 'out-of-context-guard',
      });
    }
  }
  const oocPassed = outOfContextCases.filter((item) => item.passed).length;
  return {
    testSamples: INTENT_EVAL_DATA.length,
    accuracy: Number((correct / INTENT_EVAL_DATA.length).toFixed(3)),
    confusionMatrix: matrix,
    outOfContextReport: {
      minimumRequired: 10,
      totalTested: outOfContextCases.length,
      passed: oocPassed,
      passRate: outOfContextCases.length ? Number((oocPassed / outOfContextCases.length).toFixed(3)) : 0,
      cases: outOfContextCases,
    },
  };
}

function cleanJson(text) {
  return String(text || '')
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
}

export async function generateGeminiJson(prompt, fallback) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return { ...fallback, source: 'rules', sourceDetail: 'GEMINI_API_KEY belum dikonfigurasi.' };

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(body.error?.message || `Gemini gagal dengan status ${response.status}.`);
    }

    const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('').trim();
    const parsed = JSON.parse(cleanJson(text));
    return { ...parsed, source: 'gemini' };
  } catch (error) {
    return {
      ...fallback,
      source: 'rules',
      sourceDetail: `Gemini tidak digunakan: ${error.message}`,
    };
  }
}

export async function getMenuRecommendations() {
  const [rows] = await pool.query(
    `SELECT oi.menu_name AS name, SUM(oi.qty) AS qty,
            SUM(oi.subtotal) AS revenue, COUNT(DISTINCT o.id) AS orders
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE o.status <> 'Dibatalkan'
     GROUP BY oi.menu_name
     ORDER BY qty DESC, revenue DESC
     LIMIT 5`
  );
  const menus = rows.map((row) => ({
    name: row.name,
    qty: Number(row.qty),
    revenue: Number(row.revenue),
    orders: Number(row.orders),
  }));

  const fallback = {
    summary: menus.length
      ? `${menus[0].name} paling sering dipesan dengan ${menus[0].qty} porsi.`
      : 'Belum ada transaksi untuk menyusun rekomendasi menu.',
    recommendations: menus.slice(0, 3).map((menu, index) => (
      index === 0
        ? `Pertahankan ketersediaan ${menu.name}; tercatat ${menu.qty} porsi terjual.`
        : `Pantau performa ${menu.name}; tercatat ${menu.qty} porsi terjual.`
    )),
  };

  const prompt = `Kamu asisten bisnis Warung Nasi Ayam Mak Nyus.
Gunakan HANYA fakta menu di bawah ini. Jangan menambah menu baru, persentase, atau angka yang tidak tersedia.
Balas JSON: {"summary":"...","recommendations":["..."]}
Fakta: ${JSON.stringify({ menus })}`;

  const result = await generateGeminiJson(prompt, fallback);
  const knownNames = new Set(menus.map((menu) => menu.name));
  if (!Array.isArray(result.recommendations)) result.recommendations = fallback.recommendations;
  result.recommendations = result.recommendations
    .filter((item) => typeof item === 'string')
    .filter((item) => !menus.length || knownNames.has(menus.find((menu) => item.includes(menu.name))?.name));
  if (!result.recommendations.length) result.recommendations = fallback.recommendations;

  const output = { ...result, menus };
  await saveAiHistory('menu-recommendations', JSON.stringify({ menus }), output, output.source, output.sourceDetail);
  return output;
}

const SPICY_QUESTION_RE = /\b(pedas|pedes|kepedasan|level\s*pedas|cabe|cabai|spicy|hot)\b/i;
const EXPLICIT_SPICE_VALUE_RE = /\b(tidak\s+pedas|gak\s+pedas|nggak\s+pedas|non\s+pedas|sedang\s+pedas|sangat\s+pedas|extra\s+pedas|ekstra\s+pedas|pedas\s+level\s*\d+|level\s*\d+|pedas\s+manis|pedas\s+gurih|rasa\s+pedas)\b/i;
const GUESSING_SPICE_RE = /\b(memang pedas|cukup pedas|sangat pedas|tergolong pedas|tidak terlalu pedas|rasanya pedas)\b/i;
const OWNER_ONLY_SENSITIVE_RE = /\b(omzet|omset|laba|profit|keuntungan|rugi|margin|hpp|modal\s+awal|biaya\s+operasional|balik\s+modal|penjualan\s+hari\s+ini|pendapatan\s+hari\s+ini|stok\s+menipis|stok\s+dada|stok\s+paha|stok\s+sayap|sisa\s+stok\s+potongan)\b/i;

function isChickenMenuRow(menu) {
  return menu.category === 'Paket' || (
    menu.category === 'Makanan' &&
    /(?:ayam|chicken)/i.test(menu.name || '') &&
    !/chicken\s+katsu/i.test(menu.name || '')
  );
}

function hasExplicitSpiceInfo(menu) {
  return EXPLICIT_SPICE_VALUE_RE.test(`${menu.name || ''} ${menu.description || ''}`);
}

function extractLowStockItems(menus, threshold = LOW_STOCK_THRESHOLD) {
  const alerts = [];
  const chickenParts = [
    ['stokDada', 'dada'],
    ['stokPahaAtas', 'paha atas'],
    ['stokPahaBawah', 'paha bawah'],
    ['stokSayap', 'sayap'],
  ];
  for (const menu of menus) {
    if (isChickenMenuRow(menu)) {
      for (const [field, label] of chickenParts) {
        const stock = Number(menu[field] ?? 0);
        if (stock <= threshold) {
          alerts.push({
            menuName: menu.name,
            part: label,
            stock,
            status: stock === 0 ? 'habis' : 'menipis',
            available: Boolean(menu.available),
          });
        }
      }
    } else if (menu.category === 'Makanan') {
      const stock = Number(menu.stokUmum ?? 0);
      if (stock <= threshold) {
        alerts.push({
          menuName: menu.name,
          part: 'stok umum',
          stock,
          status: stock === 0 ? 'habis' : 'menipis',
          available: Boolean(menu.available),
        });
      }
    }
  }
  return alerts;
}

const MENU_ALIASES_QA = {
  'nasi ayam goreng kremes': ['kremes', 'keremes', 'goreng kremes', 'ayam kremes'],
  'nasi ayam goreng bawang putih': ['bawang putih', 'bawangputih', 'goreng bawang'],
  'nasi ayam bakar kalasan': ['kalasan', 'ayam bakar', 'bakar kalasan'],
  'nasi chicken katsu': ['chicken katsu', 'ayam katsu', 'katsu ayam'],
  'nasi ayam bumbu madura': ['madura', 'bumbu madura', 'ayam madura'],
  'nasi dori katsu': ['dori', 'dori katsu', 'ikan dori'],
};

function findMatchingMenusInJs(question, menus) {
  const lowered = String(question || '').toLowerCase();
  const matched = [];
  const seen = new Set();
  for (const menu of menus) {
    const nameLow = String(menu.name || '').toLowerCase();
    const aliases = MENU_ALIASES_QA[nameLow] || [];
    if (nameLow && (lowered.includes(nameLow) || aliases.some((a) => lowered.includes(a)))) {
      if (!seen.has(menu.id)) {
        seen.add(menu.id);
        matched.push(menu);
      }
    }
  }
  return matched;
}

function composeCustomerDirectAnswer(question, menus, rankedDocs) {
  const lowered = String(question || '').toLowerCase();
  const matchedMenus = findMatchingMenusInJs(question, menus);
  const availableMenus = menus.filter((m) => m.available);

  const asksPrice = /harga|berapa|biaya|tarif|mahal|murah/.test(lowered);
  const asksAvail = /tersedia|ready|ada|habis|kosong|hari ini|daftar menu|menu apa/.test(lowered);
  const asksDesc = /deskripsi|apa itu|isian|isi|penjelasan|detail|terdiri|pakai apa|bahan/.test(lowered);
  const asksPartsOrRice = /bagian ayam|potongan|dada|paha|sayap|jenis nasi|daun jeruk|opsi/.test(lowered);
  const asksCheapest = /termurah|paling murah/.test(lowered);
  const asksPriciest = /termahal|paling mahal/.test(lowered);

  if (asksCheapest && availableMenus.length) {
    const minPrice = Math.min(...availableMenus.map((m) => m.price));
    const cheapest = availableMenus.filter((m) => m.price === minPrice);
    return {
      answer: `Menu tersedia dengan harga paling terjangkau saat ini: ${cheapest.map((m) => m.name).join(', ')} (Rp${minPrice.toLocaleString('id-ID')}).`,
      sources: cheapest.map((m) => m.name),
    };
  }
  if (asksPriciest && availableMenus.length) {
    const maxPrice = Math.max(...availableMenus.map((m) => m.price));
    const priciest = availableMenus.filter((m) => m.price === maxPrice);
    return {
      answer: `Menu tersedia dengan harga tertinggi saat ini: ${priciest.map((m) => m.name).join(', ')} (Rp${maxPrice.toLocaleString('id-ID')}).`,
      sources: priciest.map((m) => m.name),
    };
  }
  if (matchedMenus.length) {
    const lines = matchedMenus.map((m) => {
      const status = m.available ? 'tersedia hari ini' : 'sedang tidak tersedia';
      const priceStr = `Rp${m.price.toLocaleString('id-ID')}`;
      const desc = m.description || 'Tidak ada deskripsi tambahan.';
      if (asksPrice && !asksDesc && !asksAvail) return `Harga ${m.name} adalah ${priceStr} (${status}).`;
      if (asksAvail && !asksPrice && !asksDesc) return `${m.name} saat ini ${status} (harga ${priceStr}).`;
      if (asksDesc && !asksPrice) return `${m.name} (${status}, ${priceStr}): ${desc}.`;
      return `${m.name} (${status}), harga ${priceStr}. Deskripsi: ${desc}.`;
    });
    return { answer: lines.join(' '), sources: matchedMenus.map((m) => m.name) };
  }
  if (asksPartsOrRice) {
    return {
      answer: 'Untuk menu ayam tersedia pilihan potongan: dada, paha atas, paha bawah, dan sayap (sesuai ketersediaan stok). Tersedia juga opsi nasi putih atau nasi daun jeruk, nasi dicetak/tidak dicetak, serta timun.',
      sources: ['Opsi Kustomisasi Menu'],
    };
  }
  if (asksPrice && !asksAvail) {
    return {
      answer: menus.length
        ? `Berikut daftar harga menu kami: ${menus.map((m) => `${m.name}: Rp${m.price.toLocaleString('id-ID')} (${m.available ? 'tersedia' : 'tidak tersedia'})`).join('; ')}.`
        : 'Data harga menu belum tersedia saat ini.',
      sources: menus.map((m) => m.name),
    };
  }
  if (asksAvail) {
    const availList = availableMenus.map((m) => `${m.name} (Rp${m.price.toLocaleString('id-ID')})`).join(', ');
    return {
      answer: availableMenus.length
        ? `Menu yang tersedia hari ini: ${availList}.`
        : 'Saat ini belum ada menu yang berstatus tersedia hari ini.',
      sources: ['Daftar Menu Tersedia Hari Ini'],
    };
  }
  if (rankedDocs.length) {
    return {
      answer: rankedDocs.slice(0, 2).map((d) => d.content).join(' '),
      sources: rankedDocs.slice(0, 2).map((d) => d.title),
    };
  }
  return {
    answer: 'Maaf, saya belum menemukan informasi itu pada data warung. Silakan tanyakan langsung kepada penjual.',
    sources: [],
  };
}

function composeOwnerDirectAnswer(question, ownerContext) {
  const lowered = String(question || '').toLowerCase();
  const {
    todayDate, todayRevenue, todayOrders, dailyOperatingCost, monthlyOperatingCost,
    todayEstimatedProfitBeforeCogs, lowStockThreshold, lowStockItems, menus, recentDays, topMenus, activeOrders,
  } = ownerContext;

  const asksRevenue = /omzet|omset|penjualan|pendapatan/.test(lowered);
  const asksProfit = /laba|untung|profit|rugi|hpp|biaya operasional/.test(lowered);
  const asksStock = /stok|menipis|habis|dada|paha|sayap|persediaan|bahan/.test(lowered);
  const asksTop = /terlaris|paling laku|paling laris|favorit/.test(lowered);
  const asksActive = /aktif|menunggu|diproses|antrian/.test(lowered);
  const asksTrend = /7 hari|seminggu|minggu|tren|kemarin|tertinggi|teramai/.test(lowered);

  const sections = [];
  if (asksRevenue && !asksProfit) {
    sections.push(`Omzet hari ini (${todayDate} WIB): Rp${todayRevenue.toLocaleString('id-ID')} dari ${todayOrders} pesanan valid.`);
  }
  if (asksProfit) {
    sections.push(
      `Estimasi laba hari ini sebelum HPP (${todayDate} WIB): Rp${todayEstimatedProfitBeforeCogs.toLocaleString('id-ID')} ` +
      `(omzet hari ini Rp${todayRevenue.toLocaleString('id-ID')} dari ${todayOrders} pesanan valid dikurangi alokasi biaya operasional ` +
      `Rp${dailyOperatingCost.toLocaleString('id-ID')}/hari dari biaya bulanan Rp${monthlyOperatingCost.toLocaleString('id-ID')}). ` +
      'HPP per menu belum tercatat, sehingga ini adalah estimasi sebelum HPP, bukan laba bersih.'
    );
  }
  if (asksStock) {
    const parts = [
      ['stokDada', 'dada'],
      ['stokPahaAtas', 'paha atas'],
      ['stokPahaBawah', 'paha bawah'],
      ['stokSayap', 'sayap'],
    ].filter(([, label]) => lowered.includes(label));

    if (parts.length && menus.length) {
      const partLines = menus.filter(isChickenMenuRow).map((m) => (
        `- ${m.name}: ${parts.map(([f, l]) => `${l}: ${Number(m[f] ?? 0)}`).join(', ')}`
      ));
      sections.push(`Rincian stok bagian yang ditanyakan (batas menipis <= ${lowStockThreshold} porsi/potongan):\n${partLines.join('\n')}`);
    } else {
      const lowText = lowStockItems.length
        ? lowStockItems.map((item) => `- ${item.menuName} (${item.part}): sisa ${item.stock} (${item.status})`).join('\n')
        : `Tidak ada stok menu atau bagian ayam yang menipis (batas menipis <= ${lowStockThreshold} porsi/potongan).`;
      sections.push(`Stok menu/bagian ayam menipis (batas <= ${lowStockThreshold} porsi/potongan):\n${lowText}`);
    }
  }
  if (asksActive) {
    sections.push(`Saat ini terdapat ${activeOrders} pesanan aktif (status Menunggu atau Diproses).`);
  }
  if (asksTop) {
    sections.push(
      topMenus.length
        ? `Menu terlaris saat ini: ${topMenus.slice(0, 3).map((m) => `${m.name} (${m.qty} porsi, Rp${m.revenue.toLocaleString('id-ID')})`).join(', ')}.`
        : 'Belum ada data menu terlaris.'
    );
  }
  if (asksTrend) {
    if (!recentDays.length) {
      sections.push('Belum ada transaksi 7 hari terakhir.');
    } else if (/tertinggi|teramai/.test(lowered)) {
      const best = recentDays.reduce((a, b) => (b.revenue > a.revenue ? b : a), recentDays[0]);
      sections.push(`Dalam 7 hari terakhir, omzet tertinggi terjadi pada ${best.date} sebesar Rp${best.revenue.toLocaleString('id-ID')} (${best.orders} pesanan; estimasi sebelum HPP Rp${best.estimatedProfitBeforeCogs.toLocaleString('id-ID')}).`);
    } else {
      sections.push(`Ringkasan 7 hari terakhir (estimasi sebelum HPP, bukan laba bersih):\n${recentDays.map((d) => `- ${d.date}: omzet Rp${d.revenue.toLocaleString('id-ID')}; estimasi sebelum HPP Rp${d.estimatedProfitBeforeCogs.toLocaleString('id-ID')} (${d.orders} pesanan)`).join('\n')}`);
    }
  }

  if (sections.length) return sections.join('\n\n');
  if (!/hari ini|warung|toko|penjualan|transaksi|keuangan|laporan|ringkasan|operasional|menu|pesanan/.test(lowered)) {
    return 'Maaf, asisten analitik pemilik hanya menjawab pertanyaan operasional Warung Nasi Ayam Mak Nyus seperti omzet hari ini, estimasi laba sebelum HPP, stok menipis, pesanan aktif, menu terlaris, dan tren 7 hari terakhir.';
  }
  return `Ringkasan Operasional Hari Ini (${todayDate} WIB):\n- Omzet hari ini: Rp${todayRevenue.toLocaleString('id-ID')} (${todayOrders} pesanan valid)\n- Estimasi laba hari ini sebelum HPP: Rp${todayEstimatedProfitBeforeCogs.toLocaleString('id-ID')} (bukan laba bersih karena HPP per menu belum tercatat)\n- Pesanan aktif: ${activeOrders}\n- Status stok (batas <= ${lowStockThreshold}): ${lowStockItems.length ? `${lowStockItems.length} item/bagian menipis atau habis` : 'aman'}`;
}

export async function answerStoreQuestion(question) {
  const text = String(question || '').trim().slice(0, 1000);
  if (!text) throw new HttpError(400, 'Pertanyaan wajib diisi.');

  const [menuRows] = await pool.query(
    `SELECT id, name, category, price, description, available
     FROM menus ORDER BY available DESC, category, name`
  );
  const menus = menuRows.map((row) => ({
    id: String(row.id),
    name: row.name,
    category: row.category,
    price: Number(row.price),
    description: row.description || '',
    available: Boolean(row.available),
  }));

  const flaskResult = await callFlaskAiService('/api/ai/rag/customer', {
    body: { question: text, menus },
  });
  if (flaskResult && flaskResult.answer) {
    await saveAiHistory(
      'rag-chat',
      text,
      flaskResult,
      flaskResult.source || 'rules',
      flaskResult.sourceDetail || `Flask Vector RAG (${flaskResult.classification?.routedFlow || 'vector-rag-menu'})`
    );
    return flaskResult;
  }

  if (OWNER_ONLY_SENSITIVE_RE.test(text)) {
    const blocked = {
      answer: 'Maaf, informasi omzet, estimasi laba, biaya operasional, dan rincian stok internal hanya tersedia untuk pemilik warung di dashboard penjual. Di halaman ini Anda dapat menanyakan menu tersedia, harga, deskripsi menu, cara memesan, atau pelacakan pesanan.',
      sources: ['Batas Akses Pembeli'],
      source: 'rules',
      classification: { intent: 'di_luar_konteks', confidence: 1, routedFlow: 'access-boundary-guard' },
      retrieval: { method: 'access-boundary-guard', vectorDb: 'local-fallback', namespace: 'customer', matches: [] },
    };
    await saveAiHistory('rag-chat', text, blocked, 'rules', 'Batas akses pembeli.');
    return blocked;
  }

  const classification = classifyIntent(text);
  if (classification.intent === 'di_luar_konteks') {
    const ooc = {
      answer: 'Maaf, pertanyaan tersebut berada di luar topik layanan Warung Nasi Ayam Mak Nyus. Saya hanya dapat membantu pertanyaan seputar menu yang tersedia hari ini, harga, deskripsi, cara pemesanan, dan pelacakan pesanan.',
      sources: [],
      source: 'rules',
      classification,
      retrieval: { method: 'intent-guard-no-retrieval', vectorDb: 'local-fallback', namespace: 'customer', matches: [] },
    };
    await saveAiHistory('rag-chat', text, ooc, 'rules', 'Intent classifier route: out-of-context-guard.');
    return ooc;
  }

  if (classification.intent === 'keluhan') {
    const complaint = {
      answer: 'Mohon maaf atas kendala yang Anda alami. Silakan periksa status pesanan melalui fitur Lacak Pesanan dengan kode PK-XXXX, atau hubungi langsung penjual warung dengan menyertakan kode pesanan agar segera ditindaklanjuti.',
      sources: ['Alur Penanganan Keluhan'],
      source: 'rules',
      classification,
      retrieval: { method: 'complaint-escalation-flow', vectorDb: 'local-fallback', namespace: 'customer', matches: [] },
    };
    await saveAiHistory('rag-chat', text, complaint, 'rules', 'Intent classifier route: complaint-escalation-flow.');
    return complaint;
  }

  const availableNames = menus.filter((m) => m.available).map((m) => `${m.name} (Rp${m.price.toLocaleString('id-ID')})`);
  const docs = [
    ...menus.map((menu) => ({
      title: menu.name,
      content: `${menu.name}. Kategori: ${menu.category}. Harga: Rp${menu.price.toLocaleString('id-ID')}. Status hari ini: ${menu.available ? 'tersedia' : 'tidak tersedia'}. Deskripsi: ${menu.description || 'Tidak ada deskripsi tambahan.'} ${hasExplicitSpiceInfo(menu) ? 'Info kepedasan tercatat pada deskripsi.' : 'Tingkat kepedasan tidak tercatat pada data menu.'}`,
    })),
    {
      title: 'Daftar Menu Tersedia Hari Ini',
      content: availableNames.length ? `Menu yang tersedia hari ini: ${availableNames.join(', ')}.` : 'Saat ini belum ada menu yang tersedia.',
    },
    { title: 'Pemesanan', content: 'Pembeli dapat memilih menu, menentukan opsi ayam/nasi, memasukkan nama dan catatan, lalu mengirim pesanan. Tersedia juga kolom tempel teks pesanan (salin-tempel manual).' },
    { title: 'Pelacakan', content: 'Status pesanan dapat dilacak menggunakan kode pesanan berformat PK-XXXX setelah pesanan dibuat.' },
  ];

  if (classification.intent === 'produk' && SPICY_QUESTION_RE.test(text)) {
    const lower = text.toLowerCase();
    const matched = menus.filter((m) => lower.includes(m.name.toLowerCase()));
    const targets = matched.length ? matched : menus;
    const recorded = targets.filter(hasExplicitSpiceInfo);
    const spiceAnswer = recorded.length
      ? `Informasi kepedasan tercatat: ${recorded.map((m) => `${m.name} (${m.description})`).join('; ')}. Untuk menu lain tanpa catatan kepedasan, silakan tanyakan langsung kepada penjual.`
      : `Tingkat kepedasan untuk ${matched.length ? matched.map((m) => m.name).join(', ') : 'menu warung'} belum tercatat jelas pada data menu. Saya tidak menebak tingkat kepedasannya; silakan tanyakan langsung kepada penjual atau cantumkan permintaan level pedas di kolom catatan saat memesan.`;
    const spiceRes = {
      answer: spiceAnswer,
      sources: targets.map((m) => m.name),
      source: 'rules',
      classification,
      retrieval: { method: 'local-fallback', vectorDb: 'local-fallback', namespace: 'customer', matches: [] },
    };
    await saveAiHistory('rag-chat', text, spiceRes, 'rules', 'Spiciness guardrail.');
    return spiceRes;
  }

  if (classification.intent === 'pemesanan') {
    const lower = text.toLowerCase();
    const asksTrack = /lacak|cek status|kode|pk-|sampai mana/.test(lower);
    const asksCopyPaste = /salin|tempel|copas|teks/.test(lower);
    const orderAnswer = asksTrack && !/cara pesan|beli|order/.test(lower)
      ? 'Untuk melacak pesanan, buka tombol Lacak Pesanan di bagian atas halaman lalu masukkan kode pesanan berformat PK-XXXX yang muncul setelah pesanan dibuat.'
      : asksCopyPaste
        ? "Tempel daftar pesanan ke kolom 'Pesan dengan teks WhatsApp (salin-tempel manual)' pada panel pesanan, lalu klik 'Isi Pesanan Otomatis' sebelum menekan Kirim Pesanan."
        : 'Cara memesan: pilih menu yang tersedia pada daftar menu, atur pilihan bagian ayam/nasi bila tersedia, isi Nama Pemesan dan catatan opsional, lalu tekan Kirim Pesanan. Anda akan menerima kode PK-XXXX untuk pelacakan.';
    const orderDocs = docs.filter((d) => d.title === 'Pemesanan' || d.title === 'Pelacakan');
    const fallback = { answer: orderAnswer, sources: orderDocs.map((d) => d.title) };
    const prompt = `Jawab langsung dan ringkas pertanyaan pemesanan pembeli berdasarkan KONTEKS. Balas JSON: {"answer":"...","sources":["..."]}.\nKONTEKS: ${JSON.stringify(orderDocs)}\nPERTANYAAN: ${text}`;
    const generated = await generateGeminiJson(prompt, fallback);
    const result = {
      answer: String(generated.answer || fallback.answer).slice(0, 1500),
      sources: fallback.sources,
      source: generated.source || 'rules',
      classification,
      retrieval: { method: 'local-lexical-fallback', vectorDb: 'local-fallback', namespace: 'customer', matches: orderDocs.map((d) => ({ title: d.title, score: 1 })) },
    };
    await saveAiHistory('rag-chat', text, result, result.source, generated.sourceDetail || `Intent ${classification.intent} -> ${classification.routedFlow}`);
    return result;
  }

  const tokens = (value) => String(value).toLowerCase().match(/[a-z0-9]{2,}/g) || [];
  const queryTokens = new Set(tokens(text));
  const ranked = docs.map((doc) => {
    const docTokens = tokens(`${doc.title} ${doc.content}`);
    const score = docTokens.reduce((sum, token) => sum + (queryTokens.has(token) ? 1 : 0), 0);
    return { ...doc, score };
  }).filter((doc) => doc.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);

  const direct = composeCustomerDirectAnswer(text, menus, ranked);
  const matchedMenus = findMatchingMenusInJs(text, menus);
  const context = matchedMenus.length
    ? docs.filter((d) => matchedMenus.some((m) => m.name === d.title)).map(({ title, content }) => ({ title, content }))
    : ranked.map(({ title, content }) => ({ title, content }));
  const fallback = {
    answer: direct.answer,
    sources: direct.sources.length ? direct.sources : context.map((item) => item.title),
  };
  const prompt = `Jawab LANGSUNG dan SPESIFIK hanya apa yang ditanyakan pembeli berdasarkan KONTEKS berikut. Jangan mengarang menu, harga, atau tingkat kepedasan. Jika tingkat kepedasan tidak tercatat, jangan menebak dan arahkan pembeli bertanya ke penjual. Jangan tampilkan data omzet, laba, atau stok internal. Balas JSON: {"answer":"...","sources":["judul sumber"]}.\nKONTEKS: ${JSON.stringify(context)}\nPERTANYAAN: ${text}`;
  const generated = context.length ? await generateGeminiJson(prompt, fallback) : { ...fallback, source: 'rules' };
  let answer = String(generated.answer || fallback.answer).slice(0, 1500);
  if (GUESSING_SPICE_RE.test(answer) && !menus.some(hasExplicitSpiceInfo)) {
    answer = fallback.answer;
    generated.source = 'rules';
  }
  const result = {
    answer,
    sources: fallback.sources,
    source: generated.source || 'rules',
    classification,
    retrieval: { method: 'local-lexical-fallback', vectorDb: 'local-fallback', namespace: 'customer', matches: ranked.map((d) => ({ title: d.title, score: d.score })) },
  };
  await saveAiHistory('rag-chat', text, result, result.source, generated.sourceDetail || `Intent ${classification.intent} -> ${classification.routedFlow}`);
  return result;
}

export async function answerOwnerQuestion(question) {
  const text = String(question || '').trim().slice(0, 1000);
  if (!text) throw new HttpError(400, 'Pertanyaan wajib diisi.');

  const [[settings]] = await pool.query(
    'SELECT monthly_operating_cost FROM finance_settings WHERE id = 1'
  );
  const [[todayRow]] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 HOUR), '%Y-%m-%d') AS todayDate,
            COALESCE(SUM(CASE WHEN status <> 'Dibatalkan' AND DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') = DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 HOUR), '%Y-%m-%d') THEN total_amount ELSE 0 END), 0) AS todayRevenue,
            SUM(CASE WHEN status <> 'Dibatalkan' AND DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') = DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 HOUR), '%Y-%m-%d') THEN 1 ELSE 0 END) AS todayOrders,
            SUM(CASE WHEN status IN ('Menunggu', 'Diproses') THEN 1 ELSE 0 END) AS activeOrders
     FROM orders`
  );
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS date,
            SUM(total_amount) AS revenue, COUNT(*) AS orders
     FROM orders WHERE status <> 'Dibatalkan'
     GROUP BY DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d')
     ORDER BY date DESC LIMIT 30`
  );
  const [topMenuRows] = await pool.query(
    `SELECT oi.menu_name AS name, SUM(oi.qty) AS qty, SUM(oi.subtotal) AS revenue
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE o.status <> 'Dibatalkan'
     GROUP BY oi.menu_name
     ORDER BY qty DESC, revenue DESC
     LIMIT 5`
  );
  const [menuRows] = await pool.query(
    `SELECT id, name, category, price, available, stok_umum, stok_dada, stok_paha_bawah, stok_sayap, stok_paha_atas
     FROM menus ORDER BY name ASC`
  );

  const menus = menuRows.map((row) => ({
    id: String(row.id),
    name: row.name,
    category: row.category,
    price: Number(row.price),
    available: Boolean(row.available),
    stokUmum: Number(row.stok_umum || 0),
    stokDada: Number(row.stok_dada || 0),
    stokPahaBawah: Number(row.stok_paha_bawah || 0),
    stokSayap: Number(row.stok_sayap || 0),
    stokPahaAtas: Number(row.stok_paha_atas || 0),
  }));

  const monthlyOperatingCost = Number(settings?.monthly_operating_cost || 0);
  const dailyOverhead = Math.round(monthlyOperatingCost / 30);
  const todayDate = todayRow?.todayDate || new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const todayRevenue = Number(todayRow?.todayRevenue || 0);
  const todayOrders = Number(todayRow?.todayOrders || 0);
  const activeOrders = Number(todayRow?.activeOrders || 0);
  const todayEstimatedProfitBeforeCogs = todayRevenue - dailyOverhead;
  const lowStockItems = extractLowStockItems(menus, LOW_STOCK_THRESHOLD);
  const topMenus = topMenuRows.map((row) => ({
    name: row.name,
    qty: Number(row.qty || 0),
    revenue: Number(row.revenue || 0),
  }));

  const recentDays = rows.slice(0, 7).map((row) => ({
    date: row.date,
    revenue: Number(row.revenue || 0),
    orders: Number(row.orders || 0),
    estimatedProfitBeforeCogs: Number(row.revenue || 0) - dailyOverhead,
  }));

  const ownerContext = {
    todayDate,
    todayRevenue,
    todayOrders,
    activeOrders,
    dailyOperatingCost: dailyOverhead,
    monthlyOperatingCost,
    todayEstimatedProfitBeforeCogs,
    hppRecorded: false,
    lowStockThreshold: LOW_STOCK_THRESHOLD,
    lowStockItems,
    topMenus,
    menus,
    recentDays,
  };

  const flaskResult = await callFlaskAiService('/api/ai/rag/owner', {
    body: { question: text, ownerContext },
  });
  if (flaskResult && flaskResult.answer) {
    await saveAiHistory(
      'seller-rag-chat',
      text,
      flaskResult,
      flaskResult.source || 'rules',
      flaskResult.sourceDetail || 'Flask Vector RAG operasional pemilik.'
    );
    return flaskResult;
  }

  const lowStockText = lowStockItems.length
    ? lowStockItems.map((item) => `- ${item.menuName} (${item.part}): sisa ${item.stock} (${item.status})`).join('\n')
    : `Tidak ada stok menu atau bagian ayam yang menipis (batas menipis <= ${LOW_STOCK_THRESHOLD} porsi/potongan).`;

  const docs = [
    {
      title: 'Omzet dan Estimasi Laba Hari Ini',
      content: `Tanggal ${todayDate} WIB: omzet hari ini Rp${todayRevenue.toLocaleString('id-ID')} (${todayOrders} pesanan valid). Alokasi biaya operasional harian Rp${dailyOverhead.toLocaleString('id-ID')}. Estimasi laba hari ini sebelum HPP: Rp${todayEstimatedProfitBeforeCogs.toLocaleString('id-ID')} (bukan laba bersih karena HPP per menu belum tercatat).`,
    },
    {
      title: 'Stok Menu dan Bagian Ayam Menipis',
      content: `Batas stok menipis <= ${LOW_STOCK_THRESHOLD} porsi/potongan.\n${lowStockText}`,
    },
    {
      title: 'Ringkasan 7 Hari dan Batas Data HPP',
      content: `Ringkasan 7 hari terakhir: ${JSON.stringify(recentDays)}. HPP per menu belum tercatat sehingga angka laba adalah estimasi sebelum HPP, bukan laba bersih.`,
    },
  ];

  const fallback = {
    answer: composeOwnerDirectAnswer(text, ownerContext),
    sources: docs.map((doc) => doc.title),
  };
  const prompt = `Kamu asisten operasional untuk pemilik warung. Jawab LANGSUNG dan SPESIFIK hanya apa yang ditanyakan pemilik berdasarkan KONTEKS. Tegaskan estimasi laba adalah estimasi sebelum HPP dan bukan laba bersih. Sebutkan batas stok menipis <= ${LOW_STOCK_THRESHOLD}. Jangan mengarang. Balas JSON {"answer":"...","sources":["..."]}.\nKONTEKS: ${JSON.stringify(docs)}\nPERTANYAAN: ${text}`;
  const generated = await generateGeminiJson(prompt, fallback);
  let answer = String(generated.answer || fallback.answer).slice(0, 2000);
  if (/laba bersih/i.test(answer) && !/bukan laba bersih|sebelum hpp/i.test(answer)) {
    answer = fallback.answer;
    generated.source = 'rules';
  }
  const result = {
    answer,
    sources: fallback.sources,
    source: generated.source || 'rules',
    lowStockThreshold: LOW_STOCK_THRESHOLD,
    lowStockItems,
    todaySummary: {
      date: todayDate,
      revenue: todayRevenue,
      orders: todayOrders,
      dailyOperatingCost: dailyOverhead,
      estimatedProfitBeforeCogs: todayEstimatedProfitBeforeCogs,
      hppRecorded: false,
    },
    retrieval: { method: 'local-lexical-fallback', vectorDb: 'local-fallback', namespace: 'owner', matches: [] },
  };
  await saveAiHistory('seller-rag-chat', text, result, result.source, generated.sourceDetail || 'Data operasional pemilik.');
  return result;
}

function normalizeChickenPart(value = '') {
  const lower = String(value).toLowerCase().replace(/_/g, '-').replace(/\s+/g, ' ').trim();
  if (lower.includes('paha atas') || lower.includes('paha-atas')) return 'pahaAtas';
  if (lower.includes('paha bawah') || lower.includes('paha-bawah')) return 'pahaBawah';
  if (lower.includes('sayap')) return 'sayap';
  if (lower.includes('dada')) return 'dada';
  return null;
}

function normalizeRiceOptions(options = {}, text = '') {
  const lower = `${JSON.stringify(options)} ${text}`.toLowerCase().replace(/dicetak+k/g, 'dicetak');
  const result = {};

  if (/dada yang gede|yang gede|paha (atas|bawah)/.test(lower) && !options.chickenPart) {
    const part = lower.match(/dada|paha atas|paha bawah|sayap/)?.[0];
    const normalizedPart = normalizeChickenPart(part);
    if (normalizedPart) result.chickenPart = normalizedPart;
  }

  if (lower.includes('daun jeruk') || lower.includes('daun-jeruk')) result.jenisNasi = 'daun-jeruk';
  if (/nasi putih|putih semua/.test(lower)) result.jenisNasi = 'putih';

  if (/ga\s*dicetak|gadicetak|tidak dicetak|jangan dicetak|nasi tidak cetak/.test(lower)) {
    result.nasiDicetak = 'tidak';
  } else if (/nasi dicetak|nasinya dicetak|dicetak semua|dicetak ya/.test(lower)) {
    result.nasiDicetak = 'ya';
  }

  if (/tidak pakai timun|ga pakai timun|gak pakai timun/.test(lower)) result.timun = 'tidak';
  if (/pakai timun/.test(lower)) result.timun = 'ya';

  return result;
}

function findMenuAlias(text, menus) {
  const lower = String(text).toLowerCase();
  const aliases = [
    ['Nasi Ayam Goreng Kremes', ['kremes', 'keremes', 'goreng kremes', 'ayam kremes']],
    ['Nasi Ayam Goreng Bawang Putih', ['bawang putih', 'bawangputih', 'goreng bawang']],
    ['Nasi Ayam Bakar Kalasan', ['ayam bakar', 'bakar kalasan', 'ayam bakar kalasan']],
    ['Nasi Chicken Katsu', ['chicken katsu', 'ayam katsu', 'katsu ayam']],
    ['Nasi Ayam Bumbu Madura', ['bumbu madura', 'ayam madura', 'madura']],
    ['Nasi Dori Katsu', ['dori katsu', 'ikan dori', 'dori']],
  ];

  for (const [menuName, menuAliases] of aliases) {
    const menu = menus.find((item) => item.name === menuName);
    if (!menu) continue;
    if (menuAliases.some((alias) => lower.includes(alias))) return menu;
  }
  return menus.find((item) => lower.includes(item.name.toLowerCase())) || null;
}

function parseDeterministicOrder(text, menus) {
  const source = String(text || '');
  const lower = source.toLowerCase();
  const aliases = [
    ['Nasi Ayam Goreng Kremes', ['kremes', 'keremes', 'goreng kremes', 'ayam kremes']],
    ['Nasi Ayam Goreng Bawang Putih', ['bawang putih', 'bawangputih', 'goreng bawang']],
    ['Nasi Ayam Bakar Kalasan', ['ayam bakar', 'bakar kalasan', 'ayam bakar kalasan']],
    ['Nasi Chicken Katsu', ['chicken katsu', 'ayam katsu', 'katsu ayam']],
    ['Nasi Ayam Bumbu Madura', ['bumbu madura', 'ayam madura', 'madura']],
    ['Nasi Dori Katsu', ['dori katsu', 'ikan dori', 'dori']],
  ];
  const candidates = [];
  const addOccurrences = (needle, menu) => {
    if (!needle) return;
    let index = lower.indexOf(needle);
    while (index >= 0) {
      candidates.push({ start: index, end: index + needle.length, menu });
      index = lower.indexOf(needle, index + needle.length);
    }
  };

  for (const menu of menus) {
    addOccurrences(menu.name.toLowerCase(), menu);
    const menuAliases = aliases.find(([name]) => name === menu.name)?.[1] || [];
    for (const alias of menuAliases) addOccurrences(alias, menu);
  }

  candidates.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const mentions = [];
  for (const candidate of candidates) {
    if (mentions.some((mention) => candidate.start < mention.end && mention.start < candidate.end)) continue;
    mentions.push(candidate);
  }
  if (!mentions.length) return [];

  return mentions.flatMap((mention, index) => {
    const previousEnd = index ? mentions[index - 1].end : 0;
    const nextStart = mentions[index + 1]?.start ?? source.length;
    const beforeText = source.slice(previousEnd, mention.start);
    const afterText = source.slice(mention.end, nextStart);
    const afterQty = afterText.match(/(?:^|\s)(\d{1,2})(?=\s|$)/);
    const beforeTail = beforeText.split(/(?:,|\bdan\b|\bsama\b|\bterus\b|\blalu\b)/i).at(-1) || '';
    const beforeQty = beforeTail.match(/(?:^|\s)(\d{1,2})\s*(?:x\s*)?$/i);
    const qty = Number(afterQty?.[1] || beforeQty?.[1] || 1);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 99 || !mention.menu.available) return [];

    const itemText = `${beforeTail} ${mention.menu.name} ${afterText}`;
    const options = normalizeRiceOptions({}, itemText);
    const chickenPart = normalizeChickenPart(itemText);
    if (chickenPart) options.chickenPart = chickenPart;
    return [{
      menuId: mention.menu.id,
      name: mention.menu.name,
      price: mention.menu.price,
      qty,
      subtotal: mention.menu.price * qty,
      options: Object.keys(options).length ? options : undefined,
    }];
  });
}

export async function draftAutomaticOrder(text) {
  const cleanText = String(text || '').trim();
  if (!cleanText) throw new HttpError(400, 'Teks pesanan wajib diisi.');
  if (cleanText.length > 5000) throw new HttpError(400, 'Teks pesanan maksimal 5000 karakter.');

  const [rows] = await pool.query(
    'SELECT id, name, category, price, available, stok_umum, stok_dada, stok_paha_bawah, stok_sayap, stok_paha_atas FROM menus'
  );
  const menus = rows.map((row) => ({
    id: String(row.id),
    name: row.name,
    category: row.category,
    price: Number(row.price),
    available: Boolean(row.available),
  }));

  const fallback = {
    customerName: '',
    notes: cleanText,
    items: [],
  };
  const prompt = `Ubah chat pesanan kasir menjadi JSON pesanan.
Teks chat: ${JSON.stringify(cleanText)}
Menu persis yang tersedia: ${JSON.stringify(menus)}
Alias umum: keremes/kremes = Nasi Ayam Goreng Kremes; bawang putih = Nasi Ayam Goreng Bawang Putih; madura = Nasi Ayam Bumbu Madura; ayam bakar/bakar kalasan = Nasi Ayam Bakar Kalasan; chicken katsu/ayam katsu = Nasi Chicken Katsu.
Bagian ayam: dada, paha-bawah, paha-atas, sayap.
Opsi nasi: jenisNasi putih atau daun-jeruk; nasiDicetak ya/tidak.
Opsi lain: timun ya/tidak.
Contoh 1:
"ayam bawang putih 1 paha atas, nasi daun jeruk ga dicetak"
Jawaban: {"customerName":"","notes":"","items":[{"menuName":"Nasi Ayam Goreng Bawang Putih","qty":1,"options":{"chickenPart":"pahaAtas","jenisNasi":"daun-jeruk","nasiDicetak":"tidak"}}]}
Contoh 2:
"ayam madura 2 paha atas yang 1 nasinya ga dicetak, nasi daun jeruk semua"
Jawaban: {"customerName":"","notes":"","items":[{"menuName":"Nasi Ayam Bumbu Madura","qty":1,"options":{"chickenPart":"pahaAtas","jenisNasi":"daun-jeruk","nasiDicetak":"tidak"}},{"menuName":"Nasi Ayam Bumbu Madura","qty":1,"options":{"chickenPart":"pahaAtas","jenisNasi":"daun-jeruk","nasiDicetak":"tidak"}}]}
Contoh 3:
"1. ayam bawang putih 1 paha atas\\n2. ayam madura 1 dada nasi ga dicetak\\nnasi daun jeruk semua"
Jawaban: {"customerName":"","notes":"","items":[{"menuName":"Nasi Ayam Goreng Bawang Putih","qty":1,"options":{"chickenPart":"pahaAtas","jenisNasi":"daun-jeruk","nasiDicetak":"tidak"}},{"menuName":"Nasi Ayam Bumbu Madura","qty":1,"options":{"chickenPart":"dada","jenisNasi":"daun-jeruk","nasiDicetak":"tidak"}}]}
Aturan:
- Ciptakan satu item terpisah jika jumlah atau pilihan bagian/nasi berbeda.
- Jika nasi disebut "daun jeruk semua", terapkan jenisNasi daun-jeruk ke semua item.
- "nasi dicetak" = nasiDicetak ya; "ga dicetak/gadicetak/tidak dicetak" = tidak.
- Gunakan nama menu persis dari daftar dan jangan menambah menu.
- Jika teks ambigu, buat draft terbanyak yang dapat dipastikan dan catat sisanya di notes.
Balas HANYA JSON: {"customerName":"","notes":"","items":[{"menuName":"nama persis","qty":1,"options":{"chickenPart":"dada","jenisNasi":"putih","nasiDicetak":"tidak","timun":"ya"}}]}`;

  const parsed = await generateGeminiJson(prompt, fallback);
  const knownByName = new Map(menus.map((menu) => [menu.name.toLowerCase(), menu]));
  const items = [];
  let outputSource = parsed.source;
  let outputSourceDetail = parsed.sourceDetail;
  const deterministicItems = parseDeterministicOrder(cleanText, menus);
  // Prefer recognized menu mentions so an LLM response that merges multiple
  // dishes into one item cannot silently drop part of the customer's order.
  const useDeterministicItems = deterministicItems.length > 0;

  if (useDeterministicItems) {
    items.push(...deterministicItems);
    outputSource = 'rules';
    outputSourceDetail = 'Parser deterministik mempertahankan semua menu yang dikenali dari teks.';
  } else if (parsed.source === 'rules' && !parsed.items?.length) {
    let lastMenu = null;
    const segments = cleanText.split(/\n+/).map((segment) => segment.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
    for (const segment of segments) {
      const segmentMenu = findMenuAlias(segment, menus);
      if (!segmentMenu) {
        const globalRiceOptions = normalizeRiceOptions({}, segment);
        if (Object.keys(globalRiceOptions).length) {
          for (const item of items) {
            item.options = { ...(item.options || {}), ...globalRiceOptions };
          }
        }
      }

      const quantityOnly = /(?:^|\s)(?:mau|ambil|beli|pesan)?\s*\d{1,2}(?:\s|$)/i.test(segment);
      const menu = segmentMenu || (quantityOnly ? lastMenu : null);
      if (!menu) continue;
      lastMenu = menu;

      const lower = segment.toLowerCase();
      const quantityMatch = lower.match(/(?:^|[^\d])(\d{1,2})(?!\d)/);
      const qty = quantityMatch ? Number(quantityMatch[1]) : 1;

      if (!Number.isInteger(qty) || qty <= 0 || qty > 99) continue;
      const options = normalizeRiceOptions({}, segment);
      const chickenPart = normalizeChickenPart(lower);
      if (chickenPart) options.chickenPart = chickenPart;

      items.push({
        menuId: menu.id,
        name: menu.name,
        price: menu.price,
        qty,
        subtotal: menu.price * qty,
        options: Object.keys(options).length ? options : undefined,
      });
    }
  }

  if (!useDeterministicItems) for (const item of Array.from(parsed.items || [])) {
    const menu = knownByName.get(String(item?.menuName || '').trim().toLowerCase())
      || findMenuAlias(String(item?.menuName || ''), menus)
      || findMenuAlias(String(item?.rawText || ''), menus);
    const qty = Number(item?.qty);
    if (!menu || !Number.isInteger(qty) || qty <= 0 || qty > 99 || !menu.available) continue;

    const itemText = [item?.rawText, item?.menuName, item?.notes].filter(Boolean).join(' ');
    const options = normalizeRiceOptions(item?.options || {}, itemText);
    const directPart = normalizeChickenPart(item?.chickenPart || item?.options?.chickenPart || '');
    if (directPart) options.chickenPart = directPart;

    items.push({
      menuId: menu.id,
      name: menu.name,
      price: menu.price,
      qty,
      subtotal: menu.price * qty,
      options: Object.keys(options).length ? options : undefined,
    });
  }

  if (!items.length) {
    throw new HttpError(422, 'AI belum menemukan menu yang valid pada teks pesanan. Periksa nama menu atau catat pesanan secara manual.', {
      text: cleanText,
      source: outputSource,
    });
  }

  const output = {
    customerName: String(parsed.customerName || '').trim(),
    notes: String(parsed.notes || cleanText).trim(),
    items,
    totalItems: items.reduce((total, item) => total + item.qty, 0),
    totalAmount: items.reduce((total, item) => total + item.subtotal, 0),
    source: outputSource,
  };
  await saveAiHistory('whatsapp-paste-draft', cleanText, output, outputSource, outputSourceDetail);
  return output;
}

export async function getNoteReminders() {
  const [rows] = await pool.query(
    `SELECT id, notes, created_at
     FROM orders
     WHERE notes IS NOT NULL AND notes <> ''
     ORDER BY created_at DESC`
  );

  const now = new Date();
  const dateKey = (date) => date.toISOString().slice(0, 10);
  const today = dateKey(now);
  const yesterday = dateKey(new Date(now.getTime() - 86400000));
  const sameDayLastWeek = dateKey(new Date(now.getTime() - 7 * 86400000));

  const yesterdayNotes = rows.filter((row) => dateKey(new Date(row.created_at)) === yesterday)
    .map((row) => row.notes);
  const lastWeekNotes = rows.filter((row) => dateKey(new Date(row.created_at)) === sameDayLastWeek)
    .map((row) => row.notes);

  const fallback = {
    summary: yesterdayNotes.length
      ? `Kemarin ada ${yesterdayNotes.length} pesanan dengan catatan.`
      : 'Kemarin tidak ada catatan pelanggan.',
    reminders: [...new Set(lastWeekNotes)].slice(0, 5).map((note) => `Catatan pada hari yang sama minggu lalu: ${note}`),
  };
  const prompt = `Rangkai pengingat harian untuk pemilik tanpa menambah fakta.
Hari ini: ${today}
Kemarin: ${JSON.stringify(yesterdayNotes)}
Hari yang sama minggu lalu: ${JSON.stringify(lastWeekNotes)}
Balas JSON: {"summary":"ringkasan singkat","reminders":["pengingat spesifik"]}`;

  const output = await generateGeminiJson(prompt, fallback);
  await saveAiHistory('note-reminders', JSON.stringify({ yesterdayNotes, lastWeekNotes }), output, output.source, output.sourceDetail);
  return output;
}
