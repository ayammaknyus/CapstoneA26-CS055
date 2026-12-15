# PesanKu - Data Science Documentation

## 1. Overview

Folder `data-science/` berisi dataset, notebook analisis, implementasi model, dan artefak Data Science untuk aplikasi PesanKu pada Warung Nasi Ayam Mak Nyus.

Hasil Data Science diintegrasikan ke aplikasi utama melalui:
- **Frontend React + Vite** sebagai antarmuka pengguna dan dashboard analitik.
- **Backend Node.js + Express + MySQL** untuk API, autentikasi, pengelolaan transaksi, dan penyajian laporan.
- **AI Service Flask** untuk serving fitur AI seperti klasifikasi intent, Vector RAG, prakiraan penjualan, dan GenAI Insight.

Dashboard analitik utama merupakan bagian dari aplikasi React. Dokumentasi ini tidak menggunakan Streamlit sebagai cara menjalankan dashboard aplikasi.

## 2. Dataset

Dataset berada di folder `data/`:

| File | Keterangan |
|---|---|
| `transaksi_flat.csv` | Data transaksi historis dalam format flat untuk analisis dan sinkronisasi data historis. |
| `Dataset A26-CS055.csv` | Master data menu. |

Dokumentasi sumber data dan izin penggunaan tersedia pada [`docs/AI_DATA_AND_EVALUATION.md`](../docs/AI_DATA_AND_EVALUATION.md) di root repository.

Ringkasan dataset transaksi yang digunakan dalam notebook:
- 784 baris transaksi.
- 19 kolom.
- 608 kode pesanan unik.
- Periode data 2 November 2026 sampai 1 Desember 2026.

Angka tersebut menggambarkan snapshot dataset yang dianalisis, bukan jumlah transaksi live yang terus berubah.

## 3. Struktur Folder

```text
data-science/
├── data/
│   ├── Dataset A26-CS055.csv
│   └── transaksi_flat.csv
├── models/
│   ├── ai_insight.py
│   ├── catatan_otomatis.py
│   └── sales_forecast.py
├── notebooks/
│   ├── 01_data_understanding.ipynb
│   ├── 02_data_validation.ipynb
│   ├── 03_forecast_evaluation.ipynb
│   └── 04_classifier_evaluation.ipynb
└── outputs/
    ├── classifier_evaluation_metrics.csv
    ├── classifier_evaluation_results.csv
    ├── classifier_ooc_evaluation.csv
    ├── dashboard_kpi.csv
    ├── dashboard_performa_menu.csv
    ├── dashboard_preferensi_ayam.csv
    ├── dashboard_preferensi_nasi.csv
    ├── dashboard_preferensi_sambal.csv
    ├── dashboard_status.csv
    ├── dashboard_tren_harian.csv
    ├── dashboard_tren_jam.csv
    ├── data_quality_report.csv
    ├── forecast_evaluation_metrics.csv
    ├── forecast_test_results.csv
    ├── genai_evaluation.json
    ├── intent_evaluation.json
    ├── sales_forecast.csv
    └── sales_forecast.json
```

Folder `ai-service/` pada root repository berisi Flask API yang menggunakan modul dan model dari `data-science/models/` serta komponen AI service lainnya.

## 4. Data Understanding

Notebook: [`notebooks/01_data_understanding.ipynb`](notebooks/01_data_understanding.ipynb)

Tahapan Data Understanding dan EDA meliputi:
- Memahami struktur, tipe, dan karakteristik data transaksi.
- Menghasilkan ringkasan KPI penjualan.
- Menganalisis status pesanan.
- Menganalisis tren penjualan harian dan per jam.
- Menganalisis performa menu dan preferensi pelanggan.
- Menghasilkan file CSV untuk kebutuhan analitik aplikasi.

Output dashboard yang dihasilkan disimpan di folder `outputs/`.

## 5. Data Validation

Notebook: [`notebooks/02_data_validation.ipynb`](notebooks/02_data_validation.ipynb)

Validasi dilakukan untuk memeriksa kualitas dan konsistensi data, meliputi:
- Missing values.
- Baris duplikat.
- Validitas kuantitas, harga, dan subtotal.
- Kesesuaian subtotal dengan harga dikalikan kuantitas.
- Konsistensi total transaksi pada tingkat pesanan.
- Kesesuaian `menu_id` dan nama menu dengan master menu.
- Validitas tanggal, waktu, dan jam.
- Kesesuaian atribut `bagian_ayam` dengan jenis menu.

Ringkasan hasil pada dataset yang diuji:
- 784 baris transaksi dan 608 pesanan unik.
- Ditemukan 3 baris duplikat identik yang ditandai untuk pemeriksaan manual dan tidak dihapus otomatis.
- Terdapat 86 nilai kosong pada `bagian_ayam` untuk menu non-ayam Dori Katsu; atribut tersebut tidak berlaku untuk menu tersebut.
- Tidak ditemukan ketidaksesuaian pada pemeriksaan subtotal, total pesanan, dan referensi master menu.

Laporan validasi tersedia di [`outputs/data_quality_report.csv`](outputs/data_quality_report.csv).

## 6. Sales Forecast

Implementasi model: [`models/sales_forecast.py`](models/sales_forecast.py)  
Notebook evaluasi: [`notebooks/03_forecast_evaluation.ipynb`](notebooks/03_forecast_evaluation.ipynb)

Model memperkirakan pendapatan harian untuk 7 hari ke depan. Evaluasi membandingkan:
- **Naive Lag-7** sebagai baseline musiman, yaitu menggunakan pendapatan tujuh hari sebelumnya.
- **Ridge Regression** dengan fitur lag 1 hari, lag 7 hari, rolling mean 7 hari, dan representasi siklus hari dalam seminggu.

Evaluasi menggunakan pemisahan kronologis dengan 7 hari terakhir sebagai data uji. Metrik yang digunakan adalah MAE, RMSE, dan MAPE.

### Hasil evaluasi pada dataset snapshot

| Model | MAE | RMSE | MAPE |
|---|---:|---:|---:|
| Naive Lag-7 | Rp110.143 | Rp138.151 | 25,41% |
| Ridge Regression | Rp67.652 | Rp80.601 | 15,26% |

Pada periode pengujian tersebut, Ridge Regression menghasilkan error lebih rendah daripada baseline Naive Lag-7. Hasil evaluasi ini terbatas pada data uji yang digunakan dan bukan jaminan akurasi untuk periode mendatang.

Artefak model:
- `outputs/sales_forecast.json`
- `outputs/sales_forecast.csv`
- `outputs/forecast_evaluation_metrics.csv`
- `outputs/forecast_test_results.csv`

AI Service menyediakan endpoint `POST /api/ai/forecast` untuk menjalankan prakiraan melalui Flask. Backend Express meneruskan fitur tersebut ke AI Service dan menyajikan hasilnya kepada frontend.

## 7. Intent Classifier

Implementasi classifier berada di [`ai-service/intent_classifier.py`](../ai-service/intent_classifier.py). Notebook evaluasi: [`notebooks/04_classifier_evaluation.ipynb`](notebooks/04_classifier_evaluation.ipynb).

Classifier mengelompokkan pesan ke dalam empat intent:
- `produk`
- `pemesanan`
- `keluhan`
- `di_luar_konteks`

Model menggunakan TF-IDF fitur kata dan karakter yang digabungkan dengan Logistic Regression. Sistem juga menerapkan pemeriksaan sinyal domain dan confidence threshold untuk membantu mengarahkan pertanyaan di luar konteks ke guard.

### Hasil evaluasi

| Metrik | Hasil |
|---|---:|
| Accuracy | 91,67% |
| Macro Precision | 91,4% |
| Macro Recall | 89,3% |
| Macro F1-score | 90,0% |
| Pertanyaan di luar konteks terdeteksi | 14 dari 14 |

Evaluasi menggunakan 36 contoh kalimat yang disiapkan pada notebook, termasuk 14 pertanyaan di luar konteks. Hasil tersebut merupakan performa pada data evaluasi tersebut dan tidak menjamin hasil yang sama untuk seluruh variasi percakapan pengguna.

Artefak evaluasi:
- `outputs/classifier_evaluation_metrics.csv`
- `outputs/classifier_evaluation_results.csv`
- `outputs/classifier_ooc_evaluation.csv`
- `outputs/intent_evaluation.json`

AI Service menyediakan endpoint `POST /api/ai/intent` dan `GET /api/ai/intent/evaluate`.

## 8. Dashboard Analytics Integration

Dashboard analitik utama ditampilkan pada frontend React. Frontend mengambil data melalui backend Express, bukan menjalankan dashboard Data Science secara terpisah.

Backend menyediakan endpoint antara lain:
- `GET /api/reports/data-science` untuk analitik transaksi historis dan live.
- `GET /api/reports/analytics` untuk analitik transaksi live.
- `GET /api/reports/forecast` untuk membaca hasil prakiraan terakhir.
- `POST /api/reports/forecast/run` untuk menjalankan prakiraan melalui backend.
- `GET /api/reports/ai/insights` untuk insight penjualan.

AI Service Flask menyediakan layanan model dan AI yang dipanggil oleh backend. Detail endpoint dan konfigurasi terdapat pada README utama serta dokumentasi API.

### Dashboard output CSV

File CSV berikut merupakan artefak analisis snapshot yang digunakan untuk kebutuhan pengolahan dan pelaporan:

| File | Keterangan |
|---|---|
| `dashboard_kpi.csv` | Indikator utama bisnis. |
| `dashboard_status.csv` | Ringkasan status pesanan. |
| `dashboard_performa_menu.csv` | Performa setiap menu. |
| `dashboard_tren_harian.csv` | Tren penjualan harian. |
| `dashboard_tren_jam.csv` | Tren pesanan berdasarkan jam. |
| `dashboard_preferensi_ayam.csv` | Preferensi bagian ayam. |
| `dashboard_preferensi_nasi.csv` | Preferensi jenis nasi. |
| `dashboard_preferensi_sambal.csv` | Preferensi sambal. |

Data historis dari CSV disinkronkan oleh backend ke database sesuai mekanisme impor yang dijelaskan pada README utama. Analitik aplikasi kemudian membaca data melalui backend sehingga transaksi operasional terbaru dapat ikut ditampilkan.

## 9. GenAI and RAG

AI Service juga menyediakan kemampuan:
- Vector RAG untuk menjawab pertanyaan pelanggan terkait menu dan pemesanan.
- Layanan chatbot pemilik untuk pertanyaan operasional.
- GenAI Insight untuk menyusun ringkasan dan rekomendasi berdasarkan metrik penjualan.
- Preprocessing dan guard untuk membatasi jawaban sesuai konteks aplikasi.

Artefak evaluasi GenAI tersedia pada:
- `outputs/genai_evaluation.json`
- `outputs/intent_evaluation.json`

Rincian sumber data, izin penggunaan, evaluasi GenAI, dan pengujian pertanyaan di luar konteks dijelaskan dalam [`docs/AI_DATA_AND_EVALUATION.md`](../docs/AI_DATA_AND_EVALUATION.md).

## 10. Menjalankan Komponen Data Science

### 10.1 Menyiapkan Python environment

Dari root repository, buat dan aktifkan virtual environment jika belum tersedia.

Windows PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install pandas numpy scikit-learn matplotlib seaborn jupyter ipykernel
```

Pilih kernel `.venv` pada VS Code untuk menjalankan notebook. Pastikan dataset tersedia pada `data-science/data/`.

Jalankan notebook sesuai urutan:
1. `01_data_understanding.ipynb`
2. `02_data_validation.ipynb`
3. `03_forecast_evaluation.ipynb`
4. `04_classifier_evaluation.ipynb`

### 10.2 Menjalankan AI Service

AI Service dijalankan sebagai Flask API terpisah dari backend Express. Dari root repository:

```bash
cd ai-service
python -m pip install -r requirements.txt
python app.py
```

Secara default, layanan berjalan pada `http://127.0.0.1:5001`. Dokumentasi API tersedia pada `/docs` dan spesifikasi OpenAPI pada `/openapi.json`.

Backend Express perlu dikonfigurasi dengan `AI_SERVICE_URL=http://127.0.0.1:5001` pada `backend/.env`. Pastikan konfigurasi environment lain, termasuk kredensial layanan AI jika digunakan, mengikuti `backend/.env.example` dan README utama.

### 10.3 Menjalankan model prakiraan secara langsung

Dari root repository:

```bash
python data-science/models/sales_forecast.py
```

Script membaca dataset dari `data-science/data/` dan menyimpan hasil ke `data-science/outputs/` secara default. Pastikan dependensi `pandas`, `numpy`, dan `scikit-learn` telah terpasang.

## 11. Catatan dan Batasan

- Dataset transaksi yang dianalisis merupakan snapshot dengan rentang tanggal terbatas; hasil analisis dan evaluasi model perlu ditinjau kembali ketika data historis bertambah.
- Tiga baris duplikat identik pada hasil validasi ditandai untuk pemeriksaan manual, bukan dihapus otomatis.
- Nilai `bagian_ayam` yang kosong pada menu non-ayam merupakan atribut yang tidak berlaku.
- Hasil forecast adalah estimasi berbasis pola historis, bukan kepastian penjualan.
- Metrik classifier dan GenAI berasal dari kumpulan data evaluasi yang disiapkan; performa pada percakapan produksi dapat berbeda.
- Dashboard aplikasi utama menggunakan frontend React dan backend API. AI Service Flask menyediakan serving model AI.
