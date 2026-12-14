import { useEffect, useState } from 'react';
import { Clock, ReceiptText, TrendingUp, Trophy } from 'lucide-react';
import { isMockMode, reportApi } from '../services/api.js';
import { formatRupiah } from '../utils/format.js';
import Button from '../components/atoms/Button.jsx';
import { MetricCard, PageHeader } from '../components/molecules/index.js';
import {
  AiInsightSection,
  DashboardAnalytics,
  SalesTrendChart,
  TopMenusCard,
} from '../components/organisms/index.js';

export default function DashboardPage({ initialSummary = null, initialView = 'analytics' } = {}) {
  const [summary, setSummary] = useState(initialSummary);
  const [activeView, setActiveView] = useState(initialView);
  const [loadingSummary, setLoadingSummary] = useState(!initialSummary);
  const [summaryError, setSummaryError] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [dataScienceAnalytics, setDataScienceAnalytics] = useState(null);
  const [loadingDataScienceAnalytics, setLoadingDataScienceAnalytics] = useState(false);
  const [dataScienceAnalyticsError, setDataScienceAnalyticsError] = useState('');
  const [salesForecast, setSalesForecast] = useState(null);
  const [loadingSalesForecast, setLoadingSalesForecast] = useState(false);
  const [salesForecastError, setSalesForecastError] = useState('');
  const [aiInsight, setAiInsight] = useState(null);
  const [aiError, setAiError] = useState('');
  const [loadingAi, setLoadingAi] = useState(true);

  async function loadAnalytics({ showLoading = true } = {}) {
    if (showLoading) setLoadingAnalytics(true);
    setAnalyticsError('');
    try {
      setAnalytics(await reportApi.getDashboardAnalytics());
    } catch (err) {
      if (showLoading) setAnalytics(null);
      setAnalyticsError(err.message || 'Analisis penjualan gagal dimuat.');
    } finally {
      if (showLoading) setLoadingAnalytics(false);
    }
  }

  async function loadDataScienceAnalytics({ showLoading = true } = {}) {
    if (showLoading) setLoadingDataScienceAnalytics(true);
    setDataScienceAnalyticsError('');
    try {
      setDataScienceAnalytics(await reportApi.getDataScienceAnalytics());
    } catch (err) {
      if (showLoading) setDataScienceAnalytics(null);
      setDataScienceAnalyticsError(err.message || 'Analitik Data Science gagal dimuat.');
    } finally {
      if (showLoading) setLoadingDataScienceAnalytics(false);
    }
  }

  async function loadSalesForecast({ showLoading = true } = {}) {
    if (showLoading) setLoadingSalesForecast(true);
    setSalesForecastError('');
    try {
      setSalesForecast(await reportApi.getSalesForecast());
    } catch (err) {
      if (showLoading) setSalesForecast(null);
      setSalesForecastError(err.message || 'Prakiraan penjualan gagal dimuat.');
    } finally {
      if (showLoading) setLoadingSalesForecast(false);
    }
  }

  async function runSalesForecast() {
    setLoadingSalesForecast(true);
    setSalesForecastError('');
    try {
      setSalesForecast(await reportApi.runSalesForecast());
    } catch (err) {
      setSalesForecastError(err.message || 'Prakiraan penjualan gagal dihitung.');
    } finally {
      setLoadingSalesForecast(false);
    }
  }

  async function loadSummary() {
    setLoadingSummary(true);
    setSummaryError('');
    try {
      setSummary(await reportApi.getDashboardSummary());
    } catch (err) {
      setSummary(null);
      setSummaryError(err.message || 'Ringkasan penjualan gagal dimuat.');
    } finally {
      setLoadingSummary(false);
    }
  }

  async function loadAi(simulateError = false) {
    setLoadingAi(true);
    setAiError('');
    try {
      const [data, menuRecommendations, noteReminders] = await Promise.all([
        reportApi.getAiInsights({ simulateError }),
        reportApi.getMenuRecommendations(),
        reportApi.getNoteReminders(),
      ]);
      setAiInsight({
        ...data,
        recommendations: [
          ...(data.recommendations || []).slice(0, 1),
          ...(menuRecommendations.recommendations || []).slice(0, 1),
          ...(noteReminders.reminders || []).slice(0, 1),
        ],
        aiSource: data.source,
      });
    } catch (err) {
      setAiInsight(null);
      setAiError(err.message || 'Layanan AI tidak tersedia.');
    } finally {
      setLoadingAi(false);
    }
  }

  useEffect(() => {
    if (initialSummary) {
      setSummary(initialSummary);
      setLoadingSummary(false);
    } else loadSummary();
    loadAi(false);
  }, [initialSummary]);

  useEffect(() => {
    if (activeView === 'analytics') {
      if (!analytics && !loadingAnalytics) loadAnalytics();
      if (!dataScienceAnalytics) loadDataScienceAnalytics();
      if (!salesForecast) loadSalesForecast();
    }
  }, [activeView]);

  useEffect(() => {
    if (activeView !== 'analytics') return undefined;
    const refreshAnalytics = () => {
      void loadAnalytics({ showLoading: false });
      void loadDataScienceAnalytics({ showLoading: false });
      void loadSalesForecast({ showLoading: false });
    };
    const intervalId = window.setInterval(refreshAnalytics, 30_000);
    window.addEventListener('focus', refreshAnalytics);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshAnalytics);
    };
  }, [activeView]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Pantau operasional harian dan analisis performa bisnis dalam satu tempat."
      />

      {isMockMode && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          Dashboard berjalan dalam mode demo: transaksi hanya tersimpan di browser dan tidak masuk ke database.
          Atur <code>VITE_API_BASE_URL=http://localhost:3000/api</code> di <code>frontend/.env</code>, lalu mulai ulang Vite.
        </div>
      )}

      <div role="tablist" aria-label="Jenis dashboard" className="flex flex-wrap gap-2">
        <Button
          role="tab"
          aria-selected={activeView === 'operational'}
          variant={activeView === 'operational' ? 'pill-active' : 'pill'}
          onClick={() => setActiveView('operational')}
        >
          Dashboard Operasional
        </Button>
        <Button
          role="tab"
          aria-selected={activeView === 'analytics'}
          variant={activeView === 'analytics' ? 'pill-active' : 'pill'}
          onClick={() => setActiveView('analytics')}
        >
          Dashboard Analitik
        </Button>
      </div>

      {activeView === 'analytics' ? (
        <DashboardAnalytics
          data={analytics}
          loading={loadingAnalytics}
          error={analyticsError}
          onRetry={loadAnalytics}
          dataScienceData={dataScienceAnalytics}
          loadingDataScience={loadingDataScienceAnalytics}
          dataScienceError={dataScienceAnalyticsError}
          onRetryDataScience={loadDataScienceAnalytics}
          salesForecast={salesForecast}
          loadingSalesForecast={loadingSalesForecast}
          salesForecastError={salesForecastError}
          onRetrySalesForecast={loadSalesForecast}
          onRunSalesForecast={runSalesForecast}
        />
      ) : loadingSummary ? (
        <p role="status" className="text-sm text-[#6B5E54]">Memuat ringkasan penjualan...</p>
      ) : !summary ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-900">{summaryError}</p>
          <Button className="mt-3" onClick={loadSummary}>Coba Lagi</Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              icon={TrendingUp}
              label="Total Pendapatan"
              value={formatRupiah(summary.totalRevenue)}
              accent="text-[#C84B24]"
            />
            <MetricCard
              icon={ReceiptText}
              label="Jumlah Transaksi"
              value={`${summary.totalTransactions} transaksi`}
            />
            <MetricCard
              icon={Clock}
              label="Pesanan Aktif"
              value={`${summary.activeOrders} pesanan`}
            />
            <MetricCard
              icon={Trophy}
              label="Menu Terlaris"
              value={summary.topMenus[0]?.name || 'Belum ada data'}
              sub={summary.topMenus[0] ? `${summary.topMenus[0].qty} porsi terjual` : ''}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <SalesTrendChart dailySales={summary.dailySales} />
            <TopMenusCard topMenus={summary.topMenus} />
          </div>

          <AiInsightSection
            loadingAi={loadingAi}
            aiError={aiError}
            aiInsight={aiInsight}
            onReload={loadAi}
          />
        </>
      )}
    </div>
  );
}
