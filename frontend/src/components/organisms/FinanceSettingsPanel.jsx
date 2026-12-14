import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { reportApi } from '../../services/api.js';
import { formatRupiah } from '../../utils/format.js';
import AlertBanner from '../atoms/AlertBanner.jsx';
import Button from '../atoms/Button.jsx';
import Card from '../atoms/Card.jsx';
import Input from '../atoms/Input.jsx';
import FormField from '../molecules/FormField.jsx';

function forecastMessage(data) {
  const { forecastStatus, period, metrics } = data;
  if (forecastStatus === 'needs-capital') return 'Masukkan modal awal untuk mulai menghitung estimasi.';
  if (forecastStatus === 'insufficient-history') {
    return `Data baru mencakup ${period.observedDays} hari. Minimal 90 hari data transaksi diperlukan.`;
  }
  if (forecastStatus === 'needs-menu-costs') {
    return `${metrics.uncostedItems} item terjual belum memiliki HPP. Lengkapi biaya menu yang terjual untuk menghitung laba.`;
  }
  if (forecastStatus === 'not-profitable') {
    return 'Estimasi laba bulanan belum positif, jadi waktu balik modal belum dapat diproyeksikan.';
  }
  return `Dengan pola transaksi selama ${period.observedDays} hari, modal diperkirakan kembali dalam ${metrics.estimatedMonthsToBreakEven} bulan. Ini perkiraan sederhana, bukan kepastian.`;
}

export default function FinanceSettingsPanel({ initialData = null }) {
  const [data, setData] = useState(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (initialData) return undefined;
    let active = true;
    reportApi.getFinanceReport()
      .then((report) => {
        if (active) setData(report);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Pengaturan modal gagal dimuat.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialData]);

  function updateSetting(field, value) {
    setSaved(false);
    setData((current) => ({
      ...current,
      settings: { ...current.settings, [field]: value },
    }));
  }

  function updateMenuCost(menuId, value) {
    setSaved(false);
    setData((current) => ({
      ...current,
      menus: current.menus.map((menu) => (menu.id === menuId ? { ...menu, unitCost: value } : menu)),
    }));
  }

  async function handleSave(event) {
    event.preventDefault();
    setError('');
    setSaved(false);
    setSaving(true);
    try {
      const report = await reportApi.saveFinanceSettings({
        initialCapital: Number(data.settings.initialCapital),
        monthlyOperatingCost: Number(data.settings.monthlyOperatingCost),
        menuCosts: data.menus.map((menu) => ({
          menuId: menu.id,
          unitCost: menu.unitCost === '' || menu.unitCost === null ? null : Number(menu.unitCost),
        })),
      });
      setData(report);
      setSaved(true);
    } catch (err) {
      setError(err.message || 'Pengaturan modal gagal disimpan.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card as="section" padding="md">
      <div className="mb-5">
        <h2 className="text-base font-bold text-[#1F1915]">Modal & Perkiraan Balik Modal</h2>
        <p className="mt-1 text-xs text-[#6B5E54]">
          Isi modal awal, biaya operasional bulanan, dan HPP per menu untuk memperkirakan laba.
        </p>
      </div>

      {loading ? (
        <p role="status" className="text-sm text-[#6B5E54]">Memuat pengaturan keuangan...</p>
      ) : error && !data ? (
        <div role="alert" className="space-y-3">
          <p className="text-sm text-rose-800">{error}</p>
          <Button variant="secondary" onClick={() => window.location.reload()}>Muat Ulang</Button>
        </div>
      ) : data ? (
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(260px,0.85fr)]">
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField id="initial-capital" label="Modal awal (Rp)">
                  <Input
                    id="initial-capital"
                    type="number"
                    min="0"
                    step="1000"
                    required
                    value={data.settings.initialCapital}
                    onChange={(event) => updateSetting('initialCapital', event.target.value)}
                    className="tabular-nums"
                  />
                </FormField>
                <FormField id="monthly-operating-cost" label="Biaya operasional bulanan (Rp)">
                  <Input
                    id="monthly-operating-cost"
                    type="number"
                    min="0"
                    step="1000"
                    required
                    value={data.settings.monthlyOperatingCost}
                    onChange={(event) => updateSetting('monthlyOperatingCost', event.target.value)}
                    className="tabular-nums"
                  />
                </FormField>
              </div>

              <div className="border-t border-[#E7DFD3] pt-4">
                <h3 className="text-sm font-bold text-[#1F1915]">HPP per menu</h3>
                <p className="mb-3 mt-1 text-xs text-[#6B5E54]">Biaya bahan untuk satu porsi. Kosongkan jika belum diketahui.</p>
                <div className="space-y-3">
                  {data.menus.map((menu) => (
                    <div key={menu.id} className="grid grid-cols-[minmax(0,1fr)_minmax(120px,180px)] items-center gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-[#352C26]">{menu.name}</p>
                        <p className="text-xs text-[#6B5E54]">Harga jual {formatRupiah(menu.price)}</p>
                      </div>
                      <Input
                        id={`menu-cost-${menu.id}`}
                        type="number"
                        min="0"
                        step="500"
                        aria-label={`HPP per porsi ${menu.name}`}
                        value={menu.unitCost ?? ''}
                        onChange={(event) => updateMenuCost(menu.id, event.target.value)}
                        placeholder="HPP per porsi"
                        className="tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <aside className="space-y-3 border-t border-[#E7DFD3] pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <h3 className="text-sm font-bold text-[#1F1915]">Estimasi dari data transaksi</h3>
              <p className="text-xs text-[#6B5E54]">
                Periode {data.period.startDate || '-'} sampai {data.period.endDate || '-'} ({data.period.observedDays} hari).
              </p>
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#6B5E54]">Pendapatan tercatat</dt>
                  <dd className="text-right font-semibold tabular-nums text-[#1F1915]">{formatRupiah(data.metrics.revenue)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#6B5E54]">Estimasi laba bulanan</dt>
                  <dd className="text-right font-semibold tabular-nums text-[#1F1915]">
                    {data.metrics.estimatedMonthlyProfit === null ? 'Belum tersedia' : formatRupiah(data.metrics.estimatedMonthlyProfit)}
                  </dd>
                </div>
              </dl>
              <p className="border-l-2 border-[#D99A45] pl-3 text-sm leading-relaxed text-[#352C26]">
                {forecastMessage(data)}
              </p>
              {data.period.observedDays > 0 && data.period.observedDays < 90 && (
                <p className="text-xs text-[#6B5E54]">Riwayat masih di bawah 90 hari; hasil belum menangkap pola musiman.</p>
              )}
            </aside>
          </div>

          {error && <AlertBanner message={error} />}
          {saved && <p role="status" className="text-sm text-emerald-800">Pengaturan keuangan tersimpan.</p>}
          <div className="flex justify-end border-t border-[#E7DFD3] pt-4">
            <Button type="submit" disabled={saving}>
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </Button>
          </div>
        </form>
      ) : null}
    </Card>
  );
}
