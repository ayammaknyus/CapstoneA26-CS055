import { useState } from 'react';
import { Ban, Clock3, ReceiptText, TrendingUp } from 'lucide-react';
import Card from '../atoms/Card.jsx';
import Button from '../atoms/Button.jsx';
import { MetricCard } from '../molecules/index.js';
import { formatRupiah, formatShortDate } from '../../utils/format.js';

const STATUS_COLORS = {
  Menunggu: 'bg-[#D99A45]',
  Diproses: 'bg-[#C84B24]',
  Selesai: 'bg-[#2D6A4F]',
  Dibatalkan: 'bg-[#9B8D83]',
};

function SnapshotBar({ label, value, max, detail = '', color = 'bg-[#C84B24]' }) {
  const width = max > 0 ? Math.max((value / max) * 100, value > 0 ? 2 : 0) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-3 text-xs">
        <span className="min-w-0 break-words font-medium text-[#352C26]">{label}</span>
        <span className="shrink-0 text-right tabular-nums text-[#6B5E54]">
          {detail || value.toLocaleString('id-ID')}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[#F3EEE8]" role="presentation">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

function AnalyticsSourceTabs({ activeTab, onChange }) {
  return (
    <div role="tablist" aria-label="Sumber analitik" className="flex flex-wrap gap-2">
      <Button
        role="tab"
        aria-selected={activeTab === 'live'}
        variant={activeTab === 'live' ? 'pill-active' : 'pill'}
        onClick={() => onChange('live')}
      >
        Analitik Transaksi Live
      </Button>
      <Button
        role="tab"
        aria-selected={activeTab === 'dataset'}
        variant={activeTab === 'dataset' ? 'pill-active' : 'pill'}
        onClick={() => onChange('dataset')}
      >
        Analitik Data Science
      </Button>
    </div>
  );
}

function DataScienceSnapshot({ data, loading, error, onRetry, salesForecast, loadingSalesForecast, salesForecastError, onRetrySalesForecast, onRunSalesForecast }) {
  if (loading) {
    return <p role="status" className="text-sm text-[#6B5E54]">Memuat analitik transaksi historis...</p>;
  }
  if (!data) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">
        <p className="text-sm text-red-900">{error || 'Analitik Data Science gagal dimuat.'}</p>
        <Button className="mt-3" onClick={onRetry}>Coba Lagi</Button>
      </div>
    );
  }

  const { period, metrics, dailySales, hourlySales, statuses, topMenus, preferences } = data;
  const maxDailyRevenue = Math.max(...dailySales.map((day) => day.revenue), 1);
  const maxHourlyOrders = Math.max(...hourlySales.map((hour) => hour.orders), 1);
  const maxMenuQty = Math.max(...topMenus.map((menu) => menu.qty), 1);
  const totalStatusOrders = statuses.reduce((sum, item) => sum + item.orders, 0);
  const forecastRows = salesForecast?.forecast || [];
  const maxForecastRevenue = Math.max(...forecastRows.map((item) => item.revenue), 1);
  const forecastModelKey = salesForecast?.chosenModel?.replaceAll('-', '_') || null;
  const forecastModelMetrics = forecastModelKey ? salesForecast?.models?.[forecastModelKey] : null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-bold text-[#1F1915]">Analitik Data Science</h2>
        <p className="mt-1 text-xs text-[#6B5E54]">
          Ringkasan transaksi historis {formatShortDate(period.startDate)} - {formatShortDate(period.endDate)}.
          Data diperbarui otomatis dari database transaksi.
        </p>
      </div>

      {loadingSalesForecast ? (
        <p role="status" className="text-sm text-[#6B5E54]">Memuat prakiraan penjualan...</p>
      ) : salesForecast && salesForecast.forecast?.length ? (
        <Card as="section" padding="md">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-sm font-bold text-[#1F1915]">Prakiraan Penjualan 7 Hari</h3>
            <Button
              variant="secondary"
              size="sm"
              disabled={loadingSalesForecast}
              onClick={onRunSalesForecast}
            >
              {loadingSalesForecast ? 'Menghitung...' : 'Hitung Prakiraan'}
            </Button>
          </div>
          <p className="mb-4 mt-1 text-xs text-[#6B5E54]">
            Model terpilih: {salesForecast.chosenModel === 'ridge-regression' ? 'Ridge Regression' : 'Baseline Lag 7'}.
            {' '}MAE uji {formatRupiah(Math.round(forecastModelMetrics?.mae || 0))},
            RMSE {formatRupiah(Math.round(forecastModelMetrics?.rmse || 0))}.
          </p>
          <div className="grid grid-cols-7 items-end gap-1.5 h-44 sm:gap-3 pt-2" role="list" aria-label="Prakiraan pendapatan tujuh hari">
            {forecastRows.map((item) => {
              const height = Math.max((item.revenue / maxForecastRevenue) * 100, 4);
              return (
                <div key={item.date} role="listitem" className="flex h-full min-w-0 flex-col items-center justify-end gap-1">
                  <span className="text-[9px] sm:text-[10px] text-[#6B5E54] tabular-nums">{Math.round(item.revenue / 1000)}rb</span>
                  <div className="w-full max-w-9 rounded-t bg-[#2D6A4F]" style={{ height: `${height}%` }} title={`${formatShortDate(item.date)}: ${formatRupiah(item.revenue)}`} />
                  <span className="text-[9px] sm:text-[10px] text-[#6B5E54]">{formatShortDate(item.date)}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-[#6B5E54]">{salesForecast.disclaimer}</p>
        </Card>
      ) : salesForecastError ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-900">{salesForecastError}</p>
          <Button className="mt-3" onClick={onRetrySalesForecast}>Coba Lagi</Button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={TrendingUp}
          label="Penjualan Dibayar"
          value={formatRupiah(metrics.revenue)}
          sub={`${metrics.totalItems.toLocaleString('id-ID')} item terjual`}
          accent="text-[#C84B24]"
        />
        <MetricCard
          icon={ReceiptText}
          label="Total Pesanan"
          value={metrics.totalOrders.toLocaleString('id-ID')}
          sub={`${(metrics.totalOrders - metrics.cancelledOrders).toLocaleString('id-ID')} pesanan selain batal`}
        />
        <MetricCard
          icon={Ban}
          label="Pesanan Dibatalkan"
          value={metrics.cancelledOrders.toLocaleString('id-ID')}
          sub={`${metrics.totalOrders ? ((metrics.cancelledOrders / metrics.totalOrders) * 100).toFixed(1) : '0.0'}% dari seluruh pesanan`}
        />
        <MetricCard
          icon={Clock3}
          label="Rata-rata Nilai Transaksi"
          value={formatRupiah(metrics.averageOrderValue)}
          sub="Berdasarkan transaksi dibayar"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card as="section" padding="md" className="min-w-0 xl:col-span-7">
          <h3 className="text-sm font-bold text-[#1F1915]">Tren Penjualan Harian</h3>
          <p className="mb-4 mt-1 text-xs text-[#6B5E54]">Pendapatan transaksi valid per hari.</p>
          <div className="overflow-x-auto pb-2">
            <div
              className="grid h-48 min-w-[700px] grid-rows-[1fr_auto] items-end gap-1.5"
              style={{ gridTemplateColumns: `repeat(${dailySales.length}, minmax(0, 1fr))` }}
            >
              {dailySales.map((day) => {
                const height = day.revenue > 0
                  ? Math.max((day.revenue / maxDailyRevenue) * 100, 4)
                  : 1;
                return (
                  <div
                    key={day.date}
                    className="flex h-full min-w-0 flex-col items-center justify-end gap-1"
                    title={`${formatShortDate(day.date)}: ${formatRupiah(day.revenue)}, ${day.orders} pesanan`}
                  >
                    <div className="flex h-full w-full items-end">
                      <div
                        className="w-full rounded-t bg-[#C84B24]"
                        style={{ height: `${height}%` }}
                        aria-label={`${day.date}: ${formatRupiah(day.revenue)}`}
                      />
                    </div>
                    <span className="text-[9px] text-[#6B5E54]">
                      {new Date(`${day.date}T00:00:00`).getDate()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-[#6B5E54]">
            <span>{formatShortDate(period.startDate)}</span>
            <span>{formatShortDate(period.endDate)}</span>
          </div>
        </Card>

        <Card as="section" padding="md" className="xl:col-span-5">
          <h3 className="text-sm font-bold text-[#1F1915]">Distribusi Status Pesanan</h3>
          <p className="mb-4 mt-1 text-xs text-[#6B5E54]">{totalStatusOrders.toLocaleString('id-ID')} pesanan tersinkron.</p>
          <div className="flex h-3 overflow-hidden rounded-full bg-[#F3EEE8]" aria-label="Distribusi status pesanan">
            {statuses.map((item) => (
              <div
                key={item.status}
                className={STATUS_COLORS[item.status] || 'bg-[#9B8D83]'}
                style={{ width: `${totalStatusOrders ? (item.orders / totalStatusOrders) * 100 : 0}%` }}
                title={`${item.status}: ${item.orders}`}
              />
            ))}
          </div>
          <ul className="mt-4 space-y-3">
            {statuses.map((item) => (
              <li key={item.status} className="flex items-center justify-between gap-3 text-xs">
                <span className="flex items-center gap-2 text-[#352C26]">
                  <span className={`h-2.5 w-2.5 rounded-full ${STATUS_COLORS[item.status] || 'bg-[#9B8D83]'}`} />
                  {item.status}
                </span>
                <span className="tabular-nums text-[#6B5E54]">
                  {item.orders.toLocaleString('id-ID')} ({totalStatusOrders ? ((item.orders / totalStatusOrders) * 100).toFixed(1) : '0.0'}%)
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card as="section" padding="md" className="xl:col-span-7">
          <h3 className="text-sm font-bold text-[#1F1915]">Performa Menu Terlaris</h3>
          <p className="mb-4 mt-1 text-xs text-[#6B5E54]">Diurutkan menurut jumlah item terjual.</p>
          <ol className="space-y-4">
            {topMenus.map((menu, index) => (
              <li key={menu.name} className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words text-xs font-medium text-[#352C26]">
                    <span className="mr-2 text-[#A93B19]">{index + 1}.</span>{menu.name}
                  </span>
                  <span className="shrink-0 text-right text-xs text-[#6B5E54]">
                    {menu.qty.toLocaleString('id-ID')} item<br />{formatRupiah(menu.revenue)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#F3EEE8]">
                  <div className="h-full rounded-full bg-[#C84B24]" style={{ width: `${(menu.qty / maxMenuQty) * 100}%` }} />
                </div>
              </li>
            ))}
          </ol>
        </Card>

        <Card as="section" padding="md" className="xl:col-span-5">
          <h3 className="text-sm font-bold text-[#1F1915]">Jam Pesanan Tersibuk</h3>
          <p className="mb-4 mt-1 text-xs text-[#6B5E54]">Jumlah transaksi menurut jam WIB.</p>
          <ul className="space-y-3">
            {hourlySales.map((hour) => (
              <li key={hour.hour}>
                <SnapshotBar
                  label={`${String(hour.hour).padStart(2, '0')}:00`}
                  value={hour.orders}
                  max={maxHourlyOrders}
                  detail={`${hour.orders.toLocaleString('id-ID')} pesanan`}
                  color="bg-[#2D6A4F]"
                />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {preferences.map((preference) => {
          const total = preference.items.reduce((sum, item) => sum + item.qty, 0);
          const max = Math.max(...preference.items.map((item) => item.qty), 1);
          return (
            <Card as="section" padding="md" key={preference.title}>
              <h3 className="mb-4 text-sm font-bold text-[#1F1915]">Preferensi {preference.title}</h3>
              <ul className="space-y-4">
                {preference.items.map((item) => (
                  <li key={item.label}>
                    <SnapshotBar
                      label={item.label.replaceAll('-', ' ')}
                      value={item.qty}
                      max={max}
                      detail={`${item.qty.toLocaleString('id-ID')} (${total ? ((item.qty / total) * 100).toFixed(1) : '0.0'}%)`}
                      color="bg-[#D99A45]"
                    />
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </div>

      <p className="text-xs text-[#6B5E54]">
        Sumber: transaksi Data Science tersinkron di backend. Transaksi operasional terbaru juga dihitung bersama.
      </p>
    </div>
  );
}

export default function DashboardAnalytics({
  data,
  loading = false,
  error = '',
  onRetry,
  dataScienceData,
  loadingDataScience = false,
  dataScienceError = '',
  onRetryDataScience,
  salesForecast,
  loadingSalesForecast = false,
  salesForecastError = '',
  onRetrySalesForecast,
  onRunSalesForecast,
  initialTab = 'live',
}) {
  const [activeTab, setActiveTab] = useState(initialTab);

  if (loading) {
    return (
      <div className="space-y-5">
        <AnalyticsSourceTabs activeTab={activeTab} onChange={setActiveTab} />
        {activeTab === 'dataset'
          ? <DataScienceSnapshot
              data={dataScienceData}
              loading={loadingDataScience}
              error={dataScienceError}
              onRetry={onRetryDataScience}
              salesForecast={salesForecast}
              loadingSalesForecast={loadingSalesForecast}
              salesForecastError={salesForecastError}
              onRetrySalesForecast={onRetrySalesForecast}
              onRunSalesForecast={onRunSalesForecast}
            />
          : <p role="status" className="text-sm text-[#6B5E54]">Memuat analisis penjualan...</p>}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-5">
        <AnalyticsSourceTabs activeTab={activeTab} onChange={setActiveTab} />
        {activeTab === 'dataset' ? (
          <DataScienceSnapshot
            data={dataScienceData}
            loading={loadingDataScience}
            error={dataScienceError}
            onRetry={onRetryDataScience}
            salesForecast={salesForecast}
            loadingSalesForecast={loadingSalesForecast}
            salesForecastError={salesForecastError}
            onRetrySalesForecast={onRetrySalesForecast}
            onRunSalesForecast={onRunSalesForecast}
          />
        ) : (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">
            <p className="text-sm text-red-900">{error || 'Analisis penjualan gagal dimuat.'}</p>
            <Button className="mt-3" onClick={onRetry}>Coba Lagi</Button>
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'dataset') return (
    <div className="space-y-5">
      <AnalyticsSourceTabs activeTab={activeTab} onChange={setActiveTab} />
      <DataScienceSnapshot
        data={dataScienceData}
        loading={loadingDataScience}
        error={dataScienceError}
        onRetry={onRetryDataScience}
        salesForecast={salesForecast}
        loadingSalesForecast={loadingSalesForecast}
        salesForecastError={salesForecastError}
        onRetrySalesForecast={onRetrySalesForecast}
        onRunSalesForecast={onRunSalesForecast}
      />
    </div>
  );

  const { metrics, dailyRevenue, topMenus, insights, period } = data;
  const maxDailyRevenue = Math.max(...dailyRevenue.map((day) => day.revenue), 1);

  return (
    <div className="space-y-5">
      <AnalyticsSourceTabs activeTab={activeTab} onChange={setActiveTab} />
      <div>
        <h2 className="text-base font-bold text-[#1F1915]">Dashboard Analitik</h2>
        <p className="mt-1 text-xs text-[#6B5E54]">
          Analisis transaksi 7 hari terakhir ({formatShortDate(period.startDate)} - {formatShortDate(period.endDate)}). Pesanan dibatalkan tidak dihitung sebagai pendapatan.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={TrendingUp}
          label="Pendapatan Bersih"
          value={formatRupiah(metrics.netRevenue)}
          sub={`${metrics.validTransactions} transaksi valid`}
          accent="text-[#C84B24]"
        />
        <MetricCard
          icon={ReceiptText}
          label="Rata-rata Nilai Transaksi"
          value={formatRupiah(metrics.averageOrderValue)}
          sub="Per transaksi valid"
        />
        <MetricCard
          icon={Ban}
          label="Tingkat Pembatalan"
          value={`${metrics.cancellationRate}%`}
          sub={`${metrics.cancelledTransactions} dari ${metrics.totalTransactions} pesanan`}
        />
        <MetricCard
          icon={Clock3}
          label="Jam Pesanan Teramai"
          value={metrics.peakHour || 'Belum ada data'}
          sub={metrics.peakHour ? `${metrics.peakHourOrders} pesanan valid` : 'Berdasarkan jumlah pesanan valid'}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card as="section" padding="md" className="lg:col-span-6">
          <h3 className="text-sm font-bold text-[#1F1915]">Pendapatan Menurut Hari</h3>
          <p className="mb-4 mt-1 text-xs text-[#6B5E54]">Akumulasi pendapatan dari pesanan valid setiap hari.</p>
          <div className="grid h-44 grid-cols-7 items-end gap-1.5 pt-4 sm:gap-3" role="list" aria-label="Pendapatan harian selama 7 hari">
            {dailyRevenue.map((day) => {
              const height = day.revenue > 0
                ? Math.max(Math.round((day.revenue / maxDailyRevenue) * 100), 8)
                : 2;
              const label = day.revenue > 0 ? `${Math.round(day.revenue / 1000)}rb` : '0';
              return (
                <div key={day.date} role="listitem" className="flex h-full min-w-0 flex-col items-center justify-end gap-1">
                  <span className="text-[10px] font-medium text-[#6B5E54]">{label}</span>
                  <div
                    className="w-full max-w-9 rounded-t bg-[#C84B24] motion-reduce:transition-none"
                    style={{ height: `${height}%` }}
                    title={`${formatShortDate(day.date)}: ${formatRupiah(day.revenue)}`}
                  />
                  <span className="text-[10px] text-[#6B5E54]">{formatShortDate(day.date)}</span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card as="section" padding="md" className="lg:col-span-6">
          <h3 className="text-sm font-bold text-[#1F1915]">Menu Penyumbang Pendapatan</h3>
          <p className="mb-4 mt-1 text-xs text-[#6B5E54]">Diurutkan berdasarkan pendapatan dari menu yang terjual.</p>
          {topMenus.length ? (
            <ol className="space-y-3">
              {topMenus.map((menu, index) => (
                <li key={menu.name} className="flex min-w-0 items-start gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#FAF1EA] text-xs font-bold text-[#A93B19]">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="break-words text-sm font-semibold text-[#1F1915]">{menu.name}</span>
                      <span className="shrink-0 text-sm font-bold tabular-nums text-[#1F1915]">{formatRupiah(menu.revenue)}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6B5E54]">{menu.qty} porsi</p>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-[#6B5E54]">Belum ada data penjualan.</p>
          )}
        </Card>
      </div>

      <Card as="section" padding="md">
        <h3 className="mb-3 text-sm font-bold text-[#1F1915]">AI Insight Penjualan</h3>
        <ul className="space-y-2">
          {insights.map((insight) => (
            <li key={insight} className="text-sm leading-relaxed text-[#352C26]">{insight}</li>
          ))}
        </ul>
      </Card>

      <Card as="section" padding="md">
        <h3 className="mb-3 text-sm font-bold text-[#1F1915]">Definisi KPI</h3>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-xs sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-[#1F1915]">Pendapatan bersih</dt>
            <dd className="mt-0.5 text-[#6B5E54]">Jumlah nilai pesanan selain yang berstatus dibatalkan.</dd>
          </div>
          <div>
            <dt className="font-semibold text-[#1F1915]">Rata-rata nilai transaksi</dt>
            <dd className="mt-0.5 text-[#6B5E54]">Pendapatan bersih dibagi jumlah transaksi valid.</dd>
          </div>
          <div>
            <dt className="font-semibold text-[#1F1915]">Tingkat pembatalan</dt>
            <dd className="mt-0.5 text-[#6B5E54]">Jumlah pesanan batal dibagi seluruh pesanan, dikali 100%.</dd>
          </div>
          <div>
            <dt className="font-semibold text-[#1F1915]">Jam pesanan teramai</dt>
            <dd className="mt-0.5 text-[#6B5E54]">Jam WIB dengan jumlah pesanan valid terbanyak dalam periode.</dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}