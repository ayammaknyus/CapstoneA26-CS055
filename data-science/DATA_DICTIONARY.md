## 1. Ringkasan Dataset

| File | Granularitas | Ukuran | Fungsi |
|---|---|---|---|
| `data/transaksi_flat.csv` | **Satu baris = satu item dalam satu pesanan** | 784 baris, 19 kolom, 608 pesanan, 146 nama pelanggan, 2 Nov–1 Des 2026 | Riwayat transaksi untuk analisis, forecast, dan impor ke MySQL |
| `data/Dataset A26-CS055.csv` | Satu baris = satu menu | 6 baris, 11 kolom | Master menu: harga, deskripsi, ketersediaan, stok awal potongan ayam |

Format: CSV, pemisah koma, header pada baris pertama, encoding UTF-8. Nilai kosong ditulis sebagai sel kosong.

**Jenis data:** dummy buatan tim proyek (lihat `DATA_VALIDATION.md` bagian 1). Tabel di bawah menjelaskan struktur data, bukan kondisi nyata usaha.

## 2. `transaksi_flat.csv`

| Kolom | Tipe | Format / nilai yang valid | Kosong? | Arti | Catatan |
|---|---|---|---|---|---|
| `kode_pesanan` | teks | `PK-` + 4 digit, mis. `PK-1001`; 608 nilai unik, PK-1001–PK-1608 tanpa lompatan | Tidak | Kode pesanan yang dilihat pembeli untuk melacak pesanan | Diulang pada setiap baris item dari pesanan yang sama |
| `id_pesanan` | bilangan bulat | 1–608, unik per pesanan | Tidak | Nomor urut pesanan di sumber data | Selalu sama dengan angka kode pesanan dikurangi 1000 |
| `waktu_wib` | datetime (teks) | `YYYY-MM-DD H:MM:SS` dalam WIB (UTC+7) | Tidak | Waktu pesanan dibuat, zona WIB (saat impor ke MySQL dipetakan ke `created_at`) | **Jam tidak selalu 2 digit** (42 baris memakai `9:24:16`); parse sebagai datetime sebelum diurutkan |
| `tanggal_wib` | tanggal (teks) | `YYYY-MM-DD`, 30 nilai unik | Tidak | Tanggal dari `waktu_wib` | Konsisten dengan `waktu_wib` pada semua baris |
| `jam_wib` | bilangan bulat | 8–21 | Tidak | Jam (0–23) dari `waktu_wib` | Konsisten dengan `waktu_wib`; tidak ada pesanan di luar jam 08–21 |
| `hari` | kategori | Senin, Selasa, Rabu, Kamis, Jumat, Sabtu, Minggu | Tidak | Nama hari dari `tanggal_wib` | Konsisten dengan tanggal |
| `status` | kategori | `Menunggu`, `Diproses`, `Selesai`, `Dibatalkan` | Tidak | Status pesanan terakhir | Sama pada semua baris dalam satu pesanan. Sebaran per pesanan: Selesai 560, Dibatalkan 41, Diproses 4, Menunggu 3 |
| `dihitung_sebagai_penjualan` | kategori | `ya` bila status bukan `Dibatalkan`, selain itu `tidak` | Tidak | Penanda apakah pesanan dihitung sebagai penjualan | Mencakup status Menunggu dan Diproses; tidak ada kolom pembayaran, jadi bukan bukti "sudah dibayar" |
| `menu_id` | kategori | `m1`–`m6` | Tidak | ID menu; mengacu ke `id` pada master menu | |
| `menu_name` | teks | 6 nama menu (lihat bagian 3) | Tidak | Nama menu saat transaksi | Cocok dengan master menu untuk semua baris |
| `kategori` | kategori | Hanya `Makanan` | Tidak | Kategori menu | Konstan; tidak informatif untuk analisis |
| `harga` | bilangan bulat (Rp) | 15000 atau 17000, tanpa pemisah ribuan | Tidak | Harga satuan saat transaksi | Satu nilai tetap per menu selama periode |
| `qty` | bilangan bulat | 1–3 | Tidak | Jumlah porsi pada baris item ini | |
| `subtotal` | bilangan bulat (Rp) | `harga × qty` | Tidak | Nilai baris item | 0 selisih pada seluruh baris |
| `bagian_ayam` | kategori | `dada`, `paha-atas`, `paha-bawah`, `sayap`; **kosong** untuk m6 | **Ya (86 baris)** | Potongan ayam yang dipilih | Kosong = tidak berlaku (Nasi Dori Katsu memakai ikan). Bukan data hilang |
| `jenis_nasi` | kategori | `putih`, `daun-jeruk` | Tidak | Jenis nasi yang dipilih | |
| `sambal` | kategori | `bawang`, `ijo` | Tidak | Jenis sambal yang dipilih | |
| `total_pesanan` | bilangan bulat (Rp) | 15000–75000 | Tidak | Jumlah `subtotal` seluruh item dalam pesanan | **Nilai yang sama diulang di setiap baris pesanan** (lihat bagian 5) |
| `customer_name` | teks | `Pelanggan` + 3 digit, mis. `Pelanggan 102`; 146 nilai unik | Tidak | Pseudonim pelanggan | 133 dari 146 nama muncul pada lebih dari satu pesanan. Tidak diverifikasi sebagai satu orang yang sama; jangan dipakai untuk analisis retensi |

## 3. `Dataset A26-CS055.csv` (master menu)

| Kolom | Tipe | Format / nilai | Arti | Catatan |
|---|---|---|---|---|
| `id` | teks | `m1`–`m6` | Kunci menu | Acuan `menu_id` pada transaksi |
| `name` | teks | Nama menu | Nama menu | Identik dengan `menu_name` pada transaksi |
| `category` | teks | `Makanan` | Kategori | |
| `price` | teks | `Rp15.000` (awalan `Rp`, titik ribuan) | Harga satuan | **Berbeda format dengan `harga` pada transaksi** (bilangan bulat). Hapus `Rp` dan titik sebelum membandingkan; nilainya cocok untuk semua menu |
| `description` | teks | Kalimat bebas | Deskripsi menu | Dipakai chatbot. Untuk m6 menyatakan ikan dori, bukan ayam |
| `available` | bilangan bulat | `1` tersedia, `0` tidak | Ketersediaan menu | Semua menu bernilai 1 |
| `stok_dada` | bilangan bulat | 20 | Stok awal potongan dada | Satuan: potongan. `docs/AI_DATA_AND_EVALUATION.md` menyebut stok per bagian ayam dicatat harian |
| `stok_paha_bawah` | bilangan bulat | 20 | Stok awal potongan paha bawah | |
| `stok_sayap` | bilangan bulat | 20 | Stok awal potongan sayap | |
| `stok_paha_atas` | bilangan bulat | 20 | Stok awal potongan paha atas | |
| `total_stok_potongan` | bilangan bulat | 80 | Jumlah empat kolom stok | Selalu sama dengan jumlah keempat kolom stok. Untuk m6 nilainya tetap 80, padahal menu ini tidak memakai stok potongan ayam |

Daftar menu:

| `id` | Nama | Harga |
|---|---|---:|
| m1 | Nasi Ayam Goreng Kremes | Rp15.000 |
| m2 | Nasi Ayam Goreng Bawang Putih | Rp15.000 |
| m3 | Nasi Ayam Bakar Kalasan | Rp15.000 |
| m4 | Nasi Chicken Katsu | Rp15.000 |
| m5 | Nasi Ayam Bumbu Madura | Rp17.000 |
| m6 | Nasi Dori Katsu | Rp15.000 |

## 4. File Hasil Analisis (`outputs/`)

| File | Kolom | Arti |
|---|---|---|
| `dashboard_kpi.csv` | `KPI`, `Nilai` | Lima KPI: Total Pesanan, Total Penjualan Dibayar, Total Item Terjual, Average Order Value, Pesanan Dibatalkan. "Dibayar" berarti status bukan Dibatalkan (lihat catatan `dihitung_sebagai_penjualan`) |
| `dashboard_status.csv` | `Status Pesanan`, `Jumlah Pesanan` | Jumlah pesanan unik per status |
| `dashboard_tren_harian.csv` | `tanggal_wib`, `total_penjualan`, `total_pesanan`, `total_item` | Per tanggal, hanya pesanan berpenanda penjualan `ya` |
| `dashboard_tren_jam.csv` | `jam_wib`, `total_pesanan`, `total_penjualan` | Per jam, hanya pesanan berpenanda penjualan `ya` |
| `dashboard_performa_menu.csv` | `menu_id`, `menu_name`, `kategori`, `total_terjual`, `total_penjualan`, `jumlah_pesanan` | Per menu: porsi terjual, nilai penjualan (Rp), dan jumlah pesanan unik yang memuat menu itu |
| `dashboard_preferensi_ayam.csv` | `bagian_ayam`, `total_terjual` | Porsi per potongan; baris dengan nama kosong (117 porsi) adalah Dori Katsu |
| `dashboard_preferensi_nasi.csv` | `jenis_nasi`, `total_terjual` | Porsi per jenis nasi |
| `dashboard_preferensi_sambal.csv` | `sambal`, `total_terjual` | Porsi per jenis sambal |
| `data_quality_report.csv` | `check_name`, `value`, `status`, `notes` | Hasil pemeriksaan kualitas data (`PASS`, `REVIEW`, `INFO`) |
| `forecast_evaluation_metrics.csv` | `Model`, `MAE`, `RMSE`, `MAPE (%)` | Metrik dua model pada 7 hari uji (MAE dan RMSE dalam Rp) |
| `forecast_test_results.csv` | `date`, `actual`, `naive_lag_7`, `ridge_regression` | Aktual vs prediksi tiap model pada 7 hari uji (Rp) |
| `sales_forecast.csv` | `date`, `revenue` | Prakiraan pendapatan harian 7 hari ke depan (Rp) |
| `sales_forecast.json` | `period`, `split`, `models`, `chosenModel`, `testResults`, `forecast`, `topMenus`, `disclaimer` | Paket lengkap hasil forecast untuk backend dan AI Service |

## 5. Cara Memakai Data dengan Benar

1. **Hitung pesanan dengan `nunique(kode_pesanan)`, bukan jumlah baris.** Satu pesanan bisa punya beberapa baris (784 baris untuk 608 pesanan).
2. **Jangan menjumlahkan `total_pesanan` langsung.** Nilainya diulang di setiap baris pesanan dan akan terhitung ganda. Untuk penjualan, jumlahkan `subtotal`; untuk total per pesanan, ambil nilai pertama per `kode_pesanan`.
3. **Filter penjualan dengan `dihitung_sebagai_penjualan == "ya"`.** Pesanan `Dibatalkan` dikeluarkan; pesanan Menunggu dan Diproses tetap ikut terhitung.
4. **Parse `waktu_wib` sebagai datetime** sebelum mengurutkan atau mengambil jam.
5. **`bagian_ayam` kosong tidak perlu diisi.** Kecualikan atau beri label "Tidak berlaku" pada analisis preferensi ayam.
6. **Samakan format harga** sebelum menggabungkan dengan master menu: ubah `Rp15.000` menjadi `15000`.
