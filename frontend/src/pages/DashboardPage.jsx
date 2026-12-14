import { useEffect, useState } from 'react';
import { Clock, ReceiptText, TrendingUp, Trophy } from 'lucide-react';
import { isMockMode, reportApi } from '../services/api.js';
import { formatRupiah } from '../utils/format.js';
import Button from '../components/atoms/Button.jsx';
import Card from '../components/atoms/Card.jsx';
import { MetricCard, PageHeader } from '../components/molecules/index.js';
import {
  AiInsightSection,
  DashboardAnalytics,
  SalesTrendChart,
  TopMenusCard,
} from '../components/organisms/index.js';

function aiHistoryLabel(service) {
  return ({
    'ai-insight': 'Insight penjualan',
    'seller-rag-chat': 'Asisten analitik pemilik',
    'rag-chat': 'Asisten pelanggan',
    'menu-recommendations': 'Rekomendasi menu',
    'note-reminders': 'Pengingat catatan',
    'daily-reminder': 'Pengingat harian',
    'whatsapp-paste-draft': 'Draft pesanan copas',
  })[service] || service;
}

function aiHistoryPreview(entry) {
  let output = entry.output;
  if (typeof output === 'string') {
    try { output = JSON.parse(output); } catch { output = null; }
  }
  const result = output?.answer || output?.summary || output?.customerName;
  if (result) {
    const preview = String(result);
    if (preview.includes('estimatedProfitBeforeCogs') || preview.includes('Data 30 hari terakhir:')) {
      return 'Ringkasan omzet dan estimasi laba tersimpan';
    }
    return preview.length > 180 ? `${preview.slice(0, 177)}…` : preview;
  }
  const input = String(entry.inputText || '').trim();
  return input.startsWith('{') || input.startsWith('[') ? 'Respons AI tersimpan' : input;
}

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
  const [aiHistory, setAiHistory] = useState([]);
  const [intentText, setIntentText] = useState('Berapa harga nasi ayam?');
  const [intentResult, setIntentResult] = useState(null);
  const [intentError, setIntentError] = useState('');
  const [intentLoading, setIntentLoading] = useState(false);
  const [ownerQuestion, setOwnerQuestion] = useState('Berapa estimasi laba per hari?');
  const [ownerChatResult, setOwnerChatResult] = useState(null);
  const [ownerChatError, setOwnerChatError] = useState('');
  const [ownerChatLoading, setOwnerChatLoading] = useState(false);

  async function loadAiHistory() {
    try {
      setAiHistory(await reportApi.getAiHistory(10));
    } catch {
      setAiHistory([]);
    }
  }

  async function runIntentClassification(event) {
    event.preventDefault();
    setIntentLoading(true);
    setIntentError('');
    try {
      const result = await reportApi.classifyIntent(intentText);
      setIntentResult(result);
    } catch (err) {
      setIntentError(err.message || 'Klasifikasi intent gagal.');
    } finally {
      setIntentLoading(false);
    }
  }

  async function askOwnerChat(event) {
    event.preventDefault();
    setOwnerChatLoading(true);
    setOwnerChatError('');
    try {
      setOwnerChatResult(await reportApi.chat(ownerQuestion));
    } catch (err) {
      setOwnerChatError(err.message || 'Asisten analitik gagal menjawab.');
    } finally {
      setOwnerChatLoading(false);
    }
  }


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
    loadAiHistory();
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
        <>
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
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card as="section" padding="md">
            <h2 className="mb-2 font-bold text-[#1F1915]">Klasifikasi intent lokal</h2>
            <p className="mb-3 text-xs text-[#6B5E54]">Naive Bayes 4 kelas; evaluasi memakai 8 contoh uji tetap.</p>
            <form onSubmit={runIntentClassification} className="space-y-2">
              <input aria-label="Teks untuk klasifikasi intent" className="w-full rounded-lg border border-[#E7DFD3] px-3 py-2 text-sm" value={intentText} onChange={(event) => setIntentText(event.target.value)} />
              <Button type="submit" disabled={intentLoading || !intentText.trim()}>{intentLoading ? 'Memproses…' : 'Klasifikasikan'}</Button>
            </form>
            {intentError && <p role="alert" className="mt-2 text-sm text-red-700">{intentError}</p>}
            {intentResult && <div className="mt-3 text-sm text-[#1F1915]"><p>Intent: <strong>{intentResult.classification.intent}</strong> · keyakinan {Math.round(intentResult.classification.confidence * 100)}%</p>{intentResult.evaluation.testSamples ? <p className="text-xs text-[#6B5E54]">Akurasi evaluasi deterministik: {Math.round(intentResult.evaluation.accuracy * 100)}% ({intentResult.evaluation.testSamples} sampel)</p> : <p className="text-xs text-amber-800">Evaluasi hanya tersedia saat backend aktif.</p>}</div>}
          </Card>
          <Card as="section" padding="md">
            <div className="mb-2 flex items-center justify-between"><h2 className="font-bold text-[#1F1915]">Riwayat hasil AI</h2><Button variant="link" size="inline" onClick={loadAiHistory}>Muat ulang</Button></div>
            {!aiHistory.length ? <p className="text-sm text-[#6B5E54]">Belum ada riwayat hasil AI tersimpan.</p> : <ul className="space-y-2">{aiHistory.map((entry) => <li key={entry.id} className="border-t border-[#E7DFD3] pt-2 text-sm"><div className="flex justify-between gap-2"><strong>{aiHistoryLabel(entry.service)}</strong><span className="shrink-0 text-xs text-[#6B5E54]">{new Date(entry.createdAt).toLocaleString('id-ID')}</span></div><p className="line-clamp-2 text-xs text-[#6B5E54]">{aiHistoryPreview(entry)}</p></li>)}</ul>}
          </Card>
        </div>
        <Card as="section" padding="md">
          <h2 className="mb-2 font-bold text-[#1F1915]">Asisten analitik pemilik</h2>
          <p className="mb-3 text-xs text-[#6B5E54]">Tanyakan omzet dan estimasi laba harian. Estimasi laba belum dikurangi HPP jika biaya bahan per menu belum dicatat.</p>
          <form onSubmit={askOwnerChat} className="flex flex-col gap-2 sm:flex-row">
            <input aria-label="Tanyakan analitik usaha" className="min-w-0 flex-1 rounded-lg border border-[#E7DFD3] px-3 py-2 text-sm" value={ownerQuestion} onChange={(event) => setOwnerQuestion(event.target.value)} />
            <Button type="submit" disabled={ownerChatLoading || !ownerQuestion.trim()}>{ownerChatLoading ? 'Menganalisis…' : 'Tanya'}</Button>
          </form>
          {ownerChatError && <p role="alert" className="mt-2 text-sm text-red-700">{ownerChatError}</p>}
          {ownerChatResult && <div className="mt-3 rounded-lg bg-[#FAF7F2] p-3 text-sm"><p className="whitespace-pre-line">{ownerChatResult.answer}</p><p className="mt-2 text-xs text-[#6B5E54]">Sumber: {ownerChatResult.sources?.join(', ')} · {ownerChatResult.source}</p></div>}
        </Card>
        </>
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
