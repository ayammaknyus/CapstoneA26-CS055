import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let vite;
let DashboardPage;
let DashboardAnalytics;
let analyticsSnapshot;

const SAMPLE_SUMMARY = {
  totalRevenue: 450000,
  totalTransactions: 18,
  activeOrders: 3,
  topMenus: [
    {
      name: 'Nasi Ayam Geprek Sambal Matah Spesial Jumbo',
      qty: 24,
      revenue: 360000,
    },
  ],
  dailySales: [
    { date: '2026-11-19', revenue: 80000 },
    { date: '2026-11-20', revenue: 95000 },
    { date: '2026-11-21', revenue: 70000 },
    { date: '2026-11-22', revenue: 110000 },
    { date: '2026-11-23', revenue: 95000 },
  ],
};

function assertAllSvgsHidden(html) {
  const svgIcons = html.match(/<svg[^>]*>/g) || [];
  assert.ok(svgIcons.length > 0, 'Harus ada minimal satu ikon SVG');
  for (const svg of svgIcons) {
    assert.ok(svg.includes('aria-hidden="true"'), `SVG harus memiliki aria-hidden="true": ${svg}`);
  }
}

before(async () => {
  vite = await createServer({
    server: { middlewareMode: true, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'silent',
  });
  ({ default: DashboardPage } = await vite.ssrLoadModule('/src/pages/DashboardPage.jsx'));
  ({ default: DashboardAnalytics } = await vite.ssrLoadModule('/src/components/organisms/DashboardAnalytics.jsx'));
  ({ analyticsSnapshot } = await vite.ssrLoadModule('/src/data-science/analyticsSnapshot.js'));
});

after(async () => {
  await vite?.close();
});

test('DashboardPage dengan initialSummary merender MetricCard Menu Terlaris dengan line-clamp-2, grafik gap-1.5 sm:gap-3, dan tombol AI 44px', () => {
  const html = renderToStaticMarkup(
    React.createElement(DashboardPage, { initialSummary: SAMPLE_SUMMARY, initialView: 'operational' })
  );

  assert.ok(html.includes('Nasi Ayam Geprek Sambal Matah Spesial Jumbo'));
  const metricCardMatch = html.match(
    /<span[^>]*>Menu Terlaris<\/span>[\s\S]*?<\/div><p class="([^"]*)">Nasi Ayam Geprek Sambal Matah Spesial Jumbo<\/p>/
  );
  assert.ok(metricCardMatch, 'MetricCard Menu Terlaris harus dirender');
  assert.ok(metricCardMatch[1].includes('line-clamp-2'));
  assert.ok(metricCardMatch[1].includes('break-words'));
  assert.equal(/\btruncate\b/.test(metricCardMatch[1]), false);

  assert.match(html, /<div class="grid grid-cols-5 gap-1\.5 sm:gap-3 items-end h-44 pt-4">/);
  assert.ok(html.includes('text-[11px] sm:text-xs font-medium text-[#6B5E54]'));
  assert.ok(html.includes('motion-reduce:transition-none'));

  for (const label of ['Muat Ulang Insight', 'Uji Fallback AI']) {
    const aiBtnMatch = html.match(new RegExp(`<button\\b([^>]*)>${label}</button>`));
    assert.ok(aiBtnMatch, `Tombol ${label} harus ada`);
    assert.ok(aiBtnMatch[1].includes('min-h-[44px]'));
    assert.ok(aiBtnMatch[1].includes('inline-flex'));
    assert.ok(aiBtnMatch[1].includes('items-center'));
    assert.ok(aiBtnMatch[1].includes('px-2'));
    if (label === 'Muat Ulang Insight') {
      assert.ok(aiBtnMatch[1].includes('-ml-2 sm:ml-0'));
    }
  }

  assert.equal(html.includes('#8C7E73'), false);
  assert.equal(html.includes('focus:outline-none'), false);
  assert.equal(html.includes('—'), false);
  assertAllSvgsHidden(html);
});

test('DashboardAnalytics merender KPI, tren 7 hari, kontributor pendapatan, insight, dan definisi KPI', () => {
  const data = {
    period: { startDate: '2026-12-05', endDate: '2026-12-11' },
    metrics: {
      netRevenue: 259000,
      validTransactions: 6,
      totalTransactions: 7,
      cancelledTransactions: 1,
      averageOrderValue: 43167,
      cancellationRate: 14.3,
      peakHour: '12:00',
      peakHourOrders: 3,
    },
    dailyRevenue: Array.from({ length: 7 }, (_, index) => ({
      date: `2026-12-${String(index + 5).padStart(2, '0')}`,
      revenue: index * 10000,
    })),
    topMenus: [{ name: 'Ayam Geprek', qty: 12, revenue: 180000 }],
    insights: ['Kontributor utama: Ayam Geprek.'],
  };
  const html = renderToStaticMarkup(React.createElement(DashboardAnalytics, { data }));

  for (const text of [
    'Dashboard Analitik',
    'Pendapatan Bersih',
    'Rata-rata Nilai Transaksi',
    'Tingkat Pembatalan',
    'Jam Pesanan Teramai',
    'Pendapatan Menurut Hari',
    'Menu Penyumbang Pendapatan',
    'AI Insight Penjualan',
    'Definisi KPI',
    'Jam WIB',
  ]) {
    assert.ok(html.includes(text), `Dashboard analitik harus menampilkan ${text}`);
  }
  assert.equal((html.match(/role="listitem"/g) || []).length, 7);
  assertAllSvgsHidden(html);
});

test('DashboardAnalytics merender analitik Data Science dari data yang diberikan', () => {
  const html = renderToStaticMarkup(
    React.createElement(DashboardAnalytics, {
      dataScienceData: analyticsSnapshot,
      initialTab: 'dataset',
    })
  );

  for (const text of [
    'Analitik Transaksi Live',
    'Analitik Data Science',
    'Ringkasan transaksi historis',
    'Penjualan Dibayar',
    'Tren Penjualan Harian',
    'Distribusi Status Pesanan',
    'Performa Menu Terlaris',
    'Jam Pesanan Tersibuk',
    'Preferensi Bagian Ayam',
    'Preferensi Jenis Nasi',
    'Preferensi Pilihan Sambal',
    'Nasi Ayam Goreng Kremes',
    'Sumber: transaksi Data Science tersinkron di backend.',
  ]) {
    assert.ok(html.includes(text), `Dashboard Data Science harus menampilkan ${text}`);
  }
  assert.ok(html.includes('Rp13.200.000'));
  assert.ok(html.includes('538'));
  assertAllSvgsHidden(html);
});
