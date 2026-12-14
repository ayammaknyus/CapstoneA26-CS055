import pool from '../config/database.js';
import { HttpError } from '../utils/http-error.js';

const DEFAULT_MODEL = 'gemini-2.0-flash';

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

const INTENT_TRAINING = [
  ['menu ada apa', 'produk'], ['berapa harga ayam goreng', 'produk'], ['ayam tersedia tidak', 'produk'], ['menu paling enak', 'produk'],
  ['pesan dua ayam', 'pemesanan'], ['mau beli nasi', 'pemesanan'], ['pesanan ini bungkus', 'pemesanan'], ['tambah satu es teh', 'pemesanan'],
  ['pesananku lama sekali', 'keluhan'], ['pesanan salah', 'keluhan'], ['makanan tidak sesuai', 'keluhan'], ['komplain stok habis', 'keluhan'],
  ['cuaca hari ini', 'di_luar_konteks'], ['siapa presiden', 'di_luar_konteks'], ['hasil pertandingan bola', 'di_luar_konteks'], ['ceritakan lelucon', 'di_luar_konteks'],
];

function intentTokens(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9\s]/gi, ' ').split(/\s+/).filter((token) => token.length >= 3);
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
  const tokens = intentTokens(text);
  const labels = ['produk', 'pemesanan', 'keluhan', 'di_luar_konteks'];
  let best = 'di_luar_konteks';
  let bestScore = Number.NEGATIVE_INFINITY;
  let scores = {};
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
  const confidence = sorted[0] && sorted[1]
    ? Math.max(0, Math.min(1, 1 / (1 + Math.exp(sorted[1][1] - sorted[0][1]))))
    : 1;
  return { intent: best, confidence: Number(confidence.toFixed(3)), scores };
}

export function evaluateIntentClassifier() {
  const testData = [
    ['harga nasi ayam', 'produk'], ['apa menu hari ini', 'produk'],
    ['mau pesan dua menu', 'pemesanan'], ['tambah pesanan', 'pemesanan'],
    ['pesanan saya terlambat', 'keluhan'], ['makanan salah', 'keluhan'],
    ['siapa anda', 'di_luar_konteks'], ['cuaca sekarang', 'di_luar_konteks'],
  ];
  const matrix = { produk: {}, pemesanan: {}, keluhan: {}, di_luar_konteks: {} };
  let correct = 0;
  for (const [text, expected] of testData) {
    const predicted = classifyIntent(text).intent;
    matrix[expected][predicted] = (matrix[expected][predicted] || 0) + 1;
    if (predicted === expected) correct += 1;
  }
  return {
    testSamples: testData.length,
    accuracy: Number((correct / testData.length).toFixed(3)),
    confusionMatrix: matrix,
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

export async function answerStoreQuestion(question) {
  const text = String(question || '').trim().slice(0, 1000);
  if (!text) throw new HttpError(400, 'Pertanyaan wajib diisi.');
  const [menus] = await pool.query(
    `SELECT name, category, price, description, available
     FROM menus ORDER BY available DESC, category, name`
  );
  const docs = [
    ...menus.map((menu) => ({
      title: menu.name,
      content: `${menu.name}. Kategori: ${menu.category}. Harga: Rp${Number(menu.price).toLocaleString('id-ID')}. ${menu.description || ''} Ketersediaan: ${menu.available ? 'tersedia' : 'tidak tersedia'}.`,
    })),
    { title: 'Pemesanan', content: 'Pelanggan dapat memilih menu, memasukkan nama, menambahkan catatan, lalu mengirim pesanan dari halaman pemesanan.' },
    { title: 'Pelacakan', content: 'Status pesanan dapat dilacak menggunakan kode pesanan setelah pesanan berhasil dibuat.' },
    { title: 'Kebijakan jawaban', content: 'Jangan mengarang informasi yang tidak ada pada konteks. Sarankan menghubungi pemilik bila informasi tidak tercantum.' },
  ];
  const tokens = (value) => String(value).toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  const queryTokens = new Set(tokens(text));
  const ranked = docs.map((doc) => {
    const docTokens = tokens(`${doc.title} ${doc.content}`);
    const score = docTokens.reduce((sum, token) => sum + (queryTokens.has(token) ? 1 : 0), 0);
    return { ...doc, score };
  }).filter((doc) => doc.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
  const context = ranked.map(({ title, content }) => ({ title, content }));
  const fallback = {
    answer: context.length
      ? context.map((item) => item.content).join(' ')
      : 'Maaf, saya belum menemukan informasi itu pada data warung. Silakan tanyakan langsung kepada pemilik.',
    sources: context.map((item) => item.title),
  };
  const prompt = `Jawab pertanyaan pelanggan hanya berdasarkan konteks berikut. Jika tidak ada jawaban, katakan informasi belum tersedia. Jangan mengarang. Balas JSON: {"answer":"...","sources":["judul sumber"]}.\nKONTEKS: ${JSON.stringify(context)}\nPERTANYAAN: ${text}`;
  const generated = context.length ? await generateGeminiJson(prompt, fallback) : { ...fallback, source: 'rules' };
  const answer = String(generated.answer || fallback.answer).slice(0, 1500);
  const result = { answer, sources: fallback.sources, source: generated.source || 'rules' };
  await saveAiHistory('rag-chat', text, result, result.source, generated.sourceDetail || 'Retrieval leksikal dari data menu dan FAQ lokal.');
  return result;
}

export async function answerOwnerQuestion(question) {
  const text = String(question || '').trim().slice(0, 1000);
  if (!text) throw new HttpError(400, 'Pertanyaan wajib diisi.');
  const [[settings]] = await pool.query(
    'SELECT monthly_operating_cost FROM finance_settings WHERE id = 1'
  );
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS date,
            SUM(total_amount) AS revenue, COUNT(*) AS orders
     FROM orders WHERE status <> 'Dibatalkan'
     GROUP BY DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d')
     ORDER BY date DESC LIMIT 30`
  );
  const dailyOverhead = Math.round(Number(settings?.monthly_operating_cost || 0) / 30);
  const dailyData = rows.map((row) => ({
    date: row.date,
    revenue: Number(row.revenue || 0),
    orders: Number(row.orders || 0),
    estimatedProfitBeforeCogs: Number(row.revenue || 0) - dailyOverhead,
  }));
  const recentDays = dailyData.slice(0, 7);
  const dailyLines = recentDays.length
    ? recentDays.map((day) => `${day.date}: omzet Rp${day.revenue.toLocaleString('id-ID')}; estimasi setelah biaya operasional Rp${day.estimatedProfitBeforeCogs.toLocaleString('id-ID')} (${day.orders} pesanan).`).join('\n')
    : 'Belum ada transaksi yang tercatat.';
  const docs = [
    {
      title: 'Keuangan harian',
      content: `Ringkasan 7 hari terakhir (tanggal, omzet, estimasi setelah biaya operasional, jumlah pesanan): ${JSON.stringify(recentDays)}.`,
    },
    {
      title: 'Batas data keuntungan',
      content: 'HPP atau biaya bahan per menu belum tersedia. Karena itu laba bersih tidak bisa dihitung secara akurat; yang tersedia hanya estimasi omzet dikurangi alokasi biaya operasional, sebelum HPP.',
    },
  ];
  const tokens = (value) => String(value).toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  const queryTokens = new Set(tokens(text));
  const ranked = docs.map((doc) => ({
    ...doc,
    score: tokens(`${doc.title} ${doc.content}`).reduce((sum, token) => sum + Number(queryTokens.has(token)), 0),
  })).sort((a, b) => b.score - a.score);
  const context = ranked[0].score ? ranked : [docs[0], docs[1]];
  const fallback = {
    answer: `${dailyLines}\n\nBiaya operasional dialokasikan Rp${dailyOverhead.toLocaleString('id-ID')} per hari (biaya bulanan Rp${Number(settings?.monthly_operating_cost || 0).toLocaleString('id-ID')} dibagi 30). Ini estimasi sebelum HPP, bukan laba bersih.`,
    sources: context.map((doc) => doc.title),
  };
  const prompt = `Kamu asisten analitik untuk pemilik warung. Jawab hanya dari data konteks. Jelaskan bahwa estimasi laba belum mengurangi HPP. Jangan mengarang. Balas JSON {"answer":"...","sources":["..."]}.\nKONTEKS: ${JSON.stringify(context)}\nPERTANYAAN: ${text}`;
  const generated = await generateGeminiJson(prompt, fallback);
  const result = {
    answer: String(generated.answer || fallback.answer).slice(0, 1800),
    sources: fallback.sources,
    source: generated.source || 'rules',
  };
  await saveAiHistory('seller-rag-chat', text, result, result.source, generated.sourceDetail || 'Retrieval leksikal dari data omzet dan pengaturan finansial.');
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
  const lower = `${JSON.stringify(options)} ${text}`.toLowerCase();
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

  if (parsed.source === 'rules' && !parsed.items?.length) {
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

  for (const item of Array.from(parsed.items || [])) {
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
      source: parsed.source,
    });
  }

  const output = {
    customerName: String(parsed.customerName || '').trim(),
    notes: String(parsed.notes || cleanText).trim(),
    items,
    totalItems: items.reduce((total, item) => total + item.qty, 0),
    totalAmount: items.reduce((total, item) => total + item.subtotal, 0),
    source: parsed.source,
  };
  await saveAiHistory('whatsapp-paste-draft', cleanText, output, parsed.source, parsed.sourceDetail);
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
