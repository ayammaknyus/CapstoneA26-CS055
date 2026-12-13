import pool from '../config/database.js';
import { HttpError } from '../utils/http-error.js';

const DEFAULT_MODEL = 'gemini-2.0-flash';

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

  return { ...result, menus };
}

export async function draftAutomaticOrder(text) {
  const cleanText = String(text || '').trim();
  if (!cleanText) throw new HttpError(400, 'Teks pesanan wajib diisi.');
  if (cleanText.length > 1000) throw new HttpError(400, 'Teks pesanan maksimal 1000 karakter.');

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
  const prompt = `Ubah teks pesanan kasir menjadi JSON.
Teks: ${JSON.stringify(cleanText)}
Menu yang tersedia: ${JSON.stringify(menus)}
Pilihan bagian ayam: dada, paha-bawah, paha-atas, sayap.
Pilihan jenis nasi dan sambal boleh disimpan sebagai teks catatan.
Balas JSON: {"customerName":"","notes":"","items":[{"menuName":"nama persis dari daftar","qty":1,"chickenPart":"dada atau kosong"}]}
Aturan: gunakan nama menu persis dari daftar, jangan menambah menu, qty harus bilangan positif, dan semua item harus tersedia.`;

  const parsed = await generateGeminiJson(prompt, fallback);
  const knownByName = new Map(menus.map((menu) => [menu.name.toLowerCase(), menu]));
  const items = [];

  if (parsed.source === 'rules' && !parsed.items?.length) {
    const lowerText = cleanText.toLowerCase();
    for (const menu of menus) {
      if (!menu.available) continue;
      const lowerName = menu.name.toLowerCase();
      if (!lowerText.includes(lowerName)) continue;
      const escapedName = lowerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const before = lowerText.match(new RegExp(`(\\d+)\\s*(?:x\\s*)?${escapedName}`));
      const after = lowerText.match(new RegExp(`${escapedName}\\s*(?:sebanyak\\s*)?(\\d+)`));
      const qty = Number(before?.[1] || after?.[1] || 1);
      if (Number.isInteger(qty) && qty > 0 && qty <= 99) {
        const chickenPartMatch = lowerText.match(/\b(dada|paha[- ]bawah|paha[- ]atas|sayap)\b/);
        items.push({
          menuId: menu.id,
          name: menu.name,
          price: menu.price,
          qty,
          subtotal: menu.price * qty,
          options: chickenPartMatch && menu.category !== 'Minuman'
            ? { chickenPart: chickenPartMatch[1].replace(' ', '-') }
            : undefined,
        });
      }
    }
  }

  for (const item of Array.from(parsed.items || [])) {
    const menu = knownByName.get(String(item?.menuName || '').trim().toLowerCase());
    const qty = Number(item?.qty);
    if (!menu || !Number.isInteger(qty) || qty <= 0 || qty > 99 || !menu.available) continue;

    items.push({
      menuId: menu.id,
      name: menu.name,
      price: menu.price,
      qty,
      subtotal: menu.price * qty,
      options: item.chickenPart ? { chickenPart: item.chickenPart } : undefined,
    });
  }

  if (!items.length) {
    throw new HttpError(422, 'AI belum menemukan menu yang valid pada teks pesanan. Periksa nama menu atau catat pesanan secara manual.', {
      text: cleanText,
      source: parsed.source,
    });
  }

  return {
    customerName: String(parsed.customerName || '').trim(),
    notes: String(parsed.notes || cleanText).trim(),
    items,
    totalItems: items.reduce((total, item) => total + item.qty, 0),
    totalAmount: items.reduce((total, item) => total + item.subtotal, 0),
    source: parsed.source,
  };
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

  return generateGeminiJson(prompt, fallback);
}
