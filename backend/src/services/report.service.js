import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pool from '../config/database.js';
import { callFlaskAiService, generateGeminiJson, listAiHistory, saveAiHistory } from './ai.service.js';

const reportDir = path.dirname(fileURLToPath(import.meta.url));
const FORECAST_PATH = path.resolve(reportDir, '../../../data-science/outputs/sales_forecast.json');
const FORECAST_SCRIPT = path.resolve(reportDir, '../../../data-science/models/sales_forecast.py');
const FORECAST_PYTHON = process.env.FORECAST_PYTHON || '/opt/anaconda3/bin/python';
const execFileAsync = promisify(execFile);

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

export async function getDashboardSummary() {
  const [[totals]] = await pool.query(
    `SELECT
       COALESCE(SUM(CASE WHEN status <> 'Dibatalkan' THEN total_amount ELSE 0 END), 0) AS totalRevenue,
       SUM(CASE WHEN status <> 'Dibatalkan' THEN 1 ELSE 0 END) AS totalTransactions,
       SUM(CASE WHEN status IN ('Menunggu', 'Diproses') THEN 1 ELSE 0 END) AS activeOrders
     FROM orders`
  );

  const [topRows] = await pool.query(
    `SELECT oi.menu_name AS name, SUM(oi.qty) AS qty, SUM(oi.subtotal) AS revenue
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE o.status <> 'Dibatalkan'
     GROUP BY oi.menu_name
     ORDER BY qty DESC, revenue DESC
     LIMIT 5`
  );

  const [dailyRows] = await pool.query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN total_amount ELSE 0 END) AS revenue,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN 1 ELSE 0 END) AS count
     FROM orders
     WHERE created_at >= UTC_DATE() - INTERVAL 4 DAY
     GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')`
  );

  const today = new Date();
  const dailyMap = new Map(
    dailyRows.map((row) => [row.date, { date: row.date, revenue: Number(row.revenue), count: Number(row.count) }])
  );
  const dailySales = [];
  for (let offset = 4; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset));
    const key = dateKey(day);
    dailySales.push(dailyMap.get(key) || { date: key, revenue: 0, count: 0 });
  }

  return {
    totalRevenue: Number(totals.totalRevenue || 0),
    totalTransactions: Number(totals.totalTransactions || 0),
    activeOrders: Number(totals.activeOrders || 0),
    topMenus: topRows.map((row) => ({
      name: row.name,
      qty: Number(row.qty),
      revenue: Number(row.revenue),
    })),
    dailySales,
  };
}

export async function runSalesForecast() {
  const flaskForecast = await callFlaskAiService('/api/ai/forecast', { body: { horizon: 7 } });
  if (flaskForecast && Array.isArray(flaskForecast.forecast)) {
    return flaskForecast;
  }
  try {
    await execFileAsync(FORECAST_PYTHON, [FORECAST_SCRIPT], {
      timeout: 120000,
      maxBuffer: 1024 * 1024,
      cwd: path.resolve(reportDir, '../../..'),
    });
    return getSalesForecast();
  } catch (error) {
    return {
      period: { startDate: '', endDate: '', days: 0 },
      split: { trainDays: 0, testDays: 0, method: 'Belum tersedia' },
      models: {},
      chosenModel: null,
      testResults: [],
      forecast: [],
      topMenus: [],
      disclaimer: `Prakiraan gagal dihitung: ${error.stderr || error.message}`,
    };
  }
}

export async function getSalesForecast() {
  try {
    const raw = await readFile(FORECAST_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return {
      period: { startDate: '', endDate: '', days: 0 },
      split: { trainDays: 0, testDays: 0, method: 'Belum tersedia' },
      models: {},
      chosenModel: null,
      testResults: [],
      forecast: [],
      topMenus: [],
      disclaimer: 'Artefak prakiraan belum tersedia. Jalankan model sales_forecast.py.',
    };
  }
}

export async function getAiInsights() {
  const analytics = await getDashboardAnalytics();
  const { period, metrics } = analytics;
  const fallback = {
    summary: metrics.totalTransactions === 0
      ? 'Belum ada transaksi dalam 7 hari terakhir.'
      : `Pada periode ${period.startDate} s.d. ${period.endDate} tercatat ${metrics.validTransactions} transaksi valid dengan pendapatan bersih Rp${metrics.netRevenue.toLocaleString('id-ID')}.`,
    recommendations: analytics.insights,
  };

  if (metrics.totalTransactions === 0) {
    const emptyOutput = { ...fallback, source: 'rules', sourceDetail: 'Belum ada transaksi dalam 7 hari terakhir.' };
    await saveAiHistory('ai-insight', JSON.stringify({ period, metrics }), emptyOutput, emptyOutput.source, emptyOutput.sourceDetail);
    return emptyOutput;
  }

  const prompt = `Rangkai AI Insight untuk pemilik warung dari fakta berikut.
Angka, nama menu, dan status hanya boleh berasal dari fakta ini.
Balas JSON: {"summary":"ringkasan 1-2 kalimat","recommendations":["rekomendasi maksimal 3"]}
Fakta: ${JSON.stringify({ period, metrics, topMenus: analytics.topMenus })}`;

  const flaskOutput = await callFlaskAiService('/api/ai/genai/insight', {
    body: { period, metrics, topMenus: analytics.topMenus },
  });
  const output = flaskOutput && flaskOutput.summary
    ? flaskOutput
    : await generateGeminiJson(prompt, fallback);
  await saveAiHistory('ai-insight', JSON.stringify({ period, metrics, topMenus: analytics.topMenus }), output, output.source, output.sourceDetail);
  return output;
}

export async function getDashboardAnalytics() {
  const dateFilter = `created_at >= UTC_DATE() - INTERVAL 6 DAY
                      AND created_at < UTC_DATE() + INTERVAL 1 DAY`;
  const [[totals]] = await pool.query(
    `SELECT COUNT(*) AS totalTransactions,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN 1 ELSE 0 END) AS validTransactions,
            SUM(CASE WHEN status = 'Dibatalkan' THEN 1 ELSE 0 END) AS cancelledTransactions,
            COALESCE(SUM(CASE WHEN status <> 'Dibatalkan' THEN total_amount ELSE 0 END), 0) AS netRevenue
     FROM orders
     WHERE ${dateFilter}`
  );

  const [dailyRows] = await pool.query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN total_amount ELSE 0 END) AS revenue
     FROM orders
     WHERE ${dateFilter}
     GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')`
  );

  const [menuRows] = await pool.query(
    `SELECT oi.menu_name AS name, SUM(oi.qty) AS qty, SUM(oi.subtotal) AS revenue
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE o.status <> 'Dibatalkan'
       AND o.created_at >= UTC_DATE() - INTERVAL 6 DAY
       AND o.created_at < UTC_DATE() + INTERVAL 1 DAY
     GROUP BY oi.menu_name
     ORDER BY revenue DESC, qty DESC
     LIMIT 5`
  );

  const [peakRows] = await pool.query(
    `SELECT HOUR(DATE_ADD(created_at, INTERVAL 7 HOUR)) AS hour, COUNT(*) AS orderCount
     FROM orders
     WHERE status <> 'Dibatalkan'
       AND ${dateFilter}
     GROUP BY HOUR(DATE_ADD(created_at, INTERVAL 7 HOUR))
     ORDER BY orderCount DESC, hour ASC
     LIMIT 1`
  );

  const now = new Date();
  const dailyMap = new Map(
    dailyRows.map((row) => [row.date, Number(row.revenue)])
  );
  const dailyRevenue = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset));
    const date = dateKey(day);
    dailyRevenue.push({ date, revenue: dailyMap.get(date) || 0 });
  }

  const totalTransactions = Number(totals.totalTransactions || 0);
  const validTransactions = Number(totals.validTransactions || 0);
  const cancelledTransactions = Number(totals.cancelledTransactions || 0);
  const netRevenue = Number(totals.netRevenue || 0);
  const cancellationRate = totalTransactions
    ? Math.round((cancelledTransactions / totalTransactions) * 1000) / 10
    : 0;
  const topMenus = menuRows.map((row) => ({
    name: row.name,
    qty: Number(row.qty),
    revenue: Number(row.revenue),
  }));
  const peakHourRow = peakRows[0];
  const peakHour = peakHourRow
    ? `${String(Number(peakHourRow.hour)).padStart(2, '0')}:00`
    : null;

  const insights = [];
  if (topMenus[0]) {
    insights.push(
      `${topMenus[0].name} mencatat pendapatan tertinggi sebesar ${formatRupiahForInsight(topMenus[0].revenue)} dari ${topMenus[0].qty} porsi.`
    );
  }
  if (cancellationRate > 0) {
    insights.push(
      `${cancelledTransactions} dari ${totalTransactions} pesanan dibatalkan (${cancellationRate}%).`
    );
  } else if (totalTransactions > 0) {
    insights.push(`Tidak ada pesanan yang dibatalkan dari ${totalTransactions} pesanan dalam periode ini.`);
  }
  if (peakHour) {
    insights.push(
      `Pukul ${peakHour} WIB mencatat jumlah pesanan valid tertinggi, yaitu ${Number(peakHourRow.orderCount)} pesanan.`
    );
  }
  if (!totalTransactions) {
    insights.push('Belum ada transaksi dalam 7 hari terakhir. Insight akan muncul setelah pesanan mulai tercatat.');
  }

  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 6);

  return {
    period: { startDate: dateKey(start), endDate: dateKey(today) },
    metrics: {
      netRevenue,
      validTransactions,
      totalTransactions,
      cancelledTransactions,
      averageOrderValue: validTransactions ? Math.round(netRevenue / validTransactions) : 0,
      cancellationRate,
      peakHour,
      peakHourOrders: Number(peakHourRow?.orderCount || 0),
    },
    dailyRevenue,
    topMenus,
    insights,
  };
}

export async function getDataScienceAnalytics() {
  const [[totals]] = await pool.query(
    `SELECT COUNT(*) AS totalOrders,
            COALESCE(SUM(CASE WHEN status = 'Dibatalkan' THEN 1 ELSE 0 END), 0) AS cancelledOrders,
            COALESCE(SUM(CASE WHEN status <> 'Dibatalkan' THEN total_amount ELSE 0 END), 0) AS revenue,
            COALESCE(SUM(CASE WHEN status <> 'Dibatalkan' THEN total_items ELSE 0 END), 0) AS totalItems,
            MIN(DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d')) AS startDate,
            MAX(DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d')) AS endDate
     FROM orders`
  );
  const [dailyRows] = await pool.query(
    `SELECT DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d') AS date,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN total_amount ELSE 0 END) AS revenue,
            COUNT(*) AS orders,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN total_items ELSE 0 END) AS items
     FROM orders
     GROUP BY DATE_FORMAT(DATE_ADD(created_at, INTERVAL 7 HOUR), '%Y-%m-%d')
     ORDER BY date ASC`
  );
  const [hourlyRows] = await pool.query(
    `SELECT HOUR(DATE_ADD(created_at, INTERVAL 7 HOUR)) AS hour,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN 1 ELSE 0 END) AS orders,
            SUM(CASE WHEN status <> 'Dibatalkan' THEN total_amount ELSE 0 END) AS revenue
     FROM orders
     GROUP BY HOUR(DATE_ADD(created_at, INTERVAL 7 HOUR))
     ORDER BY hour ASC`
  );
  const [statusRows] = await pool.query(
    `SELECT status, COUNT(*) AS orders
     FROM orders
     GROUP BY status
     ORDER BY FIELD(status, 'Menunggu', 'Diproses', 'Selesai', 'Dibatalkan'), status`
  );
  const [menuRows] = await pool.query(
    `SELECT oi.menu_name AS name, MAX(m.category) AS category,
            SUM(oi.qty) AS qty, SUM(oi.subtotal) AS revenue,
            COUNT(DISTINCT o.id) AS orders
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     LEFT JOIN menus m ON m.id = oi.menu_id
     WHERE o.status <> 'Dibatalkan'
     GROUP BY oi.menu_name
     ORDER BY qty DESC, revenue DESC`
  );
  const preferenceQueries = [
    { title: 'Bagian Ayam', path: '$.chickenPart' },
    { title: 'Jenis Nasi', path: '$.jenisNasi' },
    { title: 'Pilihan Sambal', path: '$.sambal' },
  ];
  const preferences = await Promise.all(preferenceQueries.map(async ({ title, path }) => {
    const [rows] = await pool.execute(
      `SELECT extracted.label AS label, SUM(extracted.qty) AS qty
       FROM (
         SELECT JSON_UNQUOTE(JSON_EXTRACT(oi.options, ?)) AS label, oi.qty AS qty
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.status <> 'Dibatalkan'
           AND JSON_EXTRACT(oi.options, ?) IS NOT NULL
       ) AS extracted
       GROUP BY extracted.label
       ORDER BY qty DESC, label ASC`,
      [path, path]
    );
    return {
      title,
      items: rows.map((row) => ({ label: row.label, qty: Number(row.qty) })),
    };
  }));

  const totalOrders = Number(totals.totalOrders || 0);
  const revenue = Number(totals.revenue || 0);
  const validOrders = totalOrders - Number(totals.cancelledOrders || 0);
  return {
    period: {
      startDate: totals.startDate || '',
      endDate: totals.endDate || '',
    },
    metrics: {
      totalOrders,
      revenue,
      totalItems: Number(totals.totalItems || 0),
      averageOrderValue: validOrders ? Math.round(revenue / validOrders) : 0,
      cancelledOrders: Number(totals.cancelledOrders || 0),
    },
    dailySales: dailyRows.map((row) => ({
      date: row.date,
      revenue: Number(row.revenue),
      orders: Number(row.orders),
      items: Number(row.items),
    })),
    hourlySales: hourlyRows.map((row) => ({
      hour: Number(row.hour),
      orders: Number(row.orders),
      revenue: Number(row.revenue),
    })),
    statuses: statusRows.map((row) => ({
      status: row.status,
      orders: Number(row.orders),
    })),
    topMenus: menuRows.map((row) => ({
      name: row.name,
      category: row.category || '',
      qty: Number(row.qty),
      revenue: Number(row.revenue),
      orders: Number(row.orders),
    })),
    preferences,
  };
}

function formatRupiahForInsight(value) {
  return `Rp${Number(value).toLocaleString('id-ID')}`;
}
