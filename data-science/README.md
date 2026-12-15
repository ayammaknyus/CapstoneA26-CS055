# PesanKu - Data Science Documentation

## 1. Overview

Folder `data-science/` berisi dataset, notebook analisis, implementasi model, dashboard analitik Streamlit, dan artefak Data Science untuk aplikasi PesanKu pada Warung Nasi Ayam Mak Nyus.

Komponen Data Science mendukung aplikasi PesanKu melalui:
- Analisis dan validasi data transaksi.
- Dashboard analitik penjualan dan preferensi pelanggan.
- Model prakiraan penjualan.
- Artefak evaluasi classifier intent.
- Integrasi dashboard Streamlit dengan backend PesanKu melalui REST API.

Aplikasi utama PesanKu juga memiliki frontend React + Vite. Dashboard Streamlit pada folder `data-science/dashboard/` merupakan aplikasi dashboard Data Science terpisah, bukan pengganti frontend React.

## 2. Dataset

Dataset berada di folder `data/`:

| File | Keterangan |
|---|---|
| `transaksi_flat.csv` | Data transaksi historis dalam format flat untuk analisis. |
| `Dataset A26-CS055.csv` | Master data menu. |

Ringkasan dataset transaksi yang digunakan pada notebook:
- 784 baris transaksi.
- 19 kolom.
- 608 kode pesanan unik.
- Periode data: 2 November 2026 sampai 1 Desember 2026.

Angka tersebut merupakan ringkasan dataset snapshot yang dianalisis, bukan jumlah transaksi live yang terus berubah.

Dokumentasi sumber data, izin penggunaan, preprocessing, dan evaluasi AI terdapat pada [`../docs/AI_DATA_AND_EVALUATION.md`](../docs/AI_DATA_AND_EVALUATION.md).

## 3. Struktur Folder

```text
data-science/
├── dashboard/
│   ├── app.py
│   ├── api_client.py
│   ├── requirements.txt
│   ├── test_api.py
│   ├── test_api_client.py
│   └── test_api_client_unit.py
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

Folder `ai-service/` di root repository berisi Flask API untuk serving model AI. Folder `backend/` berisi backend Express dan integrasi database/API.

## 4. Data Understanding

Notebook: [`notebooks/01_data_understanding.ipynb`](notebooks/01_data_understanding.ipynb)

Tahapan Data Understanding dan Exploratory Data Analysis (EDA) meliputi:
- Memahami struktur, tipe, dan karakteristik data transaksi.
- Menghasilkan ringkasan KPI penjualan.
- Menganalisis status pesanan.
- Menganalisis tren penjualan harian dan per jam.
- Menganalisis performa menu dan preferensi pelanggan.
- Menghasilkan file CSV untuk kebutuhan dashboard analitik.

Output analisis disimpan di folder `outputs/`.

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
- **Naive Lag-7** sebagai baseline musiman, menggunakan pendapatan tujuh hari sebelumnya.
- **Ridge Regression** dengan fitur lag 1 hari, lag 7 hari, rolling mean 7 hari, dan representasi siklus hari dalam seminggu.

Evaluasi menggunakan pemisahan kronologis dengan 7 hari terakhir sebagai data uji. Metrik yang digunakan adalah MAE, RMSE, dan MAPE.

### Hasil evaluasi notebook

| Model | MAE | RMSE | MAPE |
|---|---:|---:|---:|
| Naive Lag-7 | Rp110.143 | Rp138.151 | 25,41% |
| Ridge Regression | Rp67.652 | Rp80.601 | 15,26% |

Pada periode pengujian tersebut, Ridge Regression menghasilkan error lebih rendah daripada baseline Naive Lag-7. Hasil ini terbatas pada data uji yang digunakan dan bukan jaminan akurasi untuk periode mendatang.

Artefak evaluasi:
- `outputs/forecast_evaluation_metrics.csv`
- `outputs/forecast_test_results.csv`

Artefak prakiraan:
- `outputs/sales_forecast.json`
- `outputs/sales_forecast.csv`

Model forecast juga tersedia melalui AI Service Flask dan dipanggil oleh backend PesanKu.

## 7. Intent Classifier Evaluation

Notebook evaluasi: [`notebooks/04_classifier_evaluation.ipynb`](notebooks/04_classifier_evaluation.ipynb)  
Implementasi classifier serving: [`../ai-service/intent_classifier.py`](../ai-service/intent_classifier.py)

Classifier pada AI Service mengelompokkan pesan ke dalam empat intent:
- `produk`
- `pemesanan`
- `keluhan`
- `di_luar_konteks`

Implementasi AI Service menggunakan TF-IDF fitur kata dan karakter yang digabungkan dengan Logistic Regression, disertai pemeriksaan sinyal domain dan routing ke alur yang sesuai.

### Hasil evaluasi notebook Data Science

Notebook mengevaluasi implementasi classifier aktual dari `ai-service/intent_classifier.py`, bukan membangun ulang model klasifikasi yang berbeda. Dataset evaluasi menggunakan 40 sampel training dan 36 sampel held-out testing.

| Metrik | Hasil |
|---|---:|
| Training samples | 40 |
| Testing samples | 36 |
| Accuracy | 97,22% |
| Macro Precision | 98,33% |
| Macro Recall | 96,43% |
| Macro F1-score | 97,21% |
| Contoh di luar konteks yang berhasil diarahkan | 14 dari 14 (100%) |

Pada data uji, satu contoh intent `pemesanan` diprediksi sebagai `di_luar_konteks` karena tidak memiliki sinyal kata kunci domain warung/pesanan. Temuan ini tercatat pada hasil evaluasi untuk ditinjau, bukan dihapus dari perhitungan metrik.

Evaluasi notebook Data Science dan evaluasi internal AI Service melalui `ai-service/evaluate_genai.py` serta artefak `outputs/intent_evaluation.json` merupakan proses evaluasi yang berbeda. Keduanya menggunakan implementasi classifier yang sama, tetapi angka dan artefaknya harus dibaca sesuai cakupan serta prosedur masing-masing; jangan menganggapnya sebagai satu pengujian yang sama.

Artefak notebook:
- `outputs/classifier_evaluation_metrics.csv`
- `outputs/classifier_evaluation_results.csv`
- `outputs/classifier_ooc_evaluation.csv`

## 8. Dashboard Analytics

Dashboard Data Science menggunakan **Streamlit** dan berada di `dashboard/`. Dashboard ini berjalan sebagai aplikasi terpisah dari frontend React PesanKu.

### Sumber data dashboard

Dashboard memuat file CSV hasil analisis snapshot dari folder `outputs/`:
- `dashboard_kpi.csv`
- `dashboard_status.csv`
- `dashboard_performa_menu.csv`
- `dashboard_tren_harian.csv`
- `dashboard_tren_jam.csv`
- `dashboard_preferensi_ayam.csv`
- `dashboard_preferensi_nasi.csv`
- `dashboard_preferensi_sambal.csv`

Dashboard juga menggunakan backend PesanKu melalui `api_client.py` untuk autentikasi admin dan mengambil data API, termasuk profil admin, ringkasan dashboard, menu, pesanan, dan AI insights.

### Komponen analitik

**Key Performance Indicators**
- Total Pesanan.
- Total Penjualan Dibayar.
- Total Item Terjual.
- Average Order Value.
- Pesanan Dibatalkan.

**Status Pesanan**
- Menunggu.
- Diproses.
- Selesai.
- Dibatalkan.

**Tren Penjualan**
- Total penjualan per tanggal.
- Jumlah pesanan per tanggal.
- Total item per tanggal.
- Jumlah pesanan dan penjualan berdasarkan jam.

**Performa Menu dan Preferensi**
- Total item terjual dan total penjualan per menu.
- Preferensi bagian ayam.
- Preferensi jenis nasi.
- Preferensi sambal.

## 9. Integrasi dengan Aplikasi PesanKu

Arsitektur komponen yang terkait dengan Data Science:

- **Streamlit Dashboard** (`data-science/dashboard/`): dashboard analitik terpisah yang membaca CSV snapshot dan memanggil backend API.
- **Frontend React + Vite** (`frontend/`): antarmuka utama aplikasi PesanKu, termasuk dashboard admin.
- **Backend Express + MySQL** (`backend/`): menyediakan API, autentikasi, transaksi, dan laporan.
- **AI Service Flask** (`ai-service/`): menyediakan serving model AI, termasuk intent classifier, Vector RAG, forecast, dan GenAI Insight.

Backend mengimpor data historis dari `data-science/data/transaksi_flat.csv` secara idempoten saat startup, sesuai mekanisme yang dijelaskan pada README utama. Data historis dan transaksi operasional dapat digunakan bersama oleh fitur analitik aplikasi.

## 10. Technology Stack

- Python
- Pandas
- NumPy
- Scikit-learn
- Matplotlib
- Seaborn
- Plotly
- Requests
- Jupyter Notebook
- Streamlit
- Flask (AI Service)
- CSV dan JSON

## 11. Menjalankan Notebook

Dari root repository, aktifkan virtual environment yang digunakan untuk Data Science. Contoh pada Windows PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install pandas numpy scikit-learn matplotlib seaborn jupyter ipykernel
```

Pilih kernel `.venv` pada VS Code. Pastikan kedua dataset tersedia di `data-science/data/`, kemudian jalankan notebook sesuai urutan:

1. `01_data_understanding.ipynb`
2. `02_data_validation.ipynb`
3. `03_forecast_evaluation.ipynb`
4. `04_classifier_evaluation.ipynb`

## 12. Menjalankan Dashboard Streamlit

Pastikan MySQL dan backend PesanKu sudah berjalan. Dari root repository:

```bash
cd data-science/dashboard
python -m pip install -r requirements.txt
streamlit run app.py
```

Buka URL lokal yang ditampilkan Streamlit, biasanya `http://localhost:8501`. Dashboard meminta login admin PesanKu dan secara default mengakses backend melalui:

```text
http://localhost:3000/api
```

Untuk menggunakan alamat backend lain, atur environment variable `PESANKU_API_BASE_URL`, misalnya:

```powershell
$env:PESANKU_API_BASE_URL="http://localhost:3000/api"
```

Dashboard Streamlit menggunakan endpoint backend untuk login admin, validasi sesi, ringkasan dashboard, menu, pesanan, dan AI insights. Pastikan backend aktif dan akun admin sudah tersedia.

## 13. Menjalankan AI Service Flask

AI Service Flask dijalankan terpisah dari dashboard Streamlit dan backend Express. Dari root repository:

```bash
cd ai-service
python -m pip install -r requirements.txt
python app.py
```

Secara default, AI Service berjalan di `http://127.0.0.1:5001`. Backend Express perlu diarahkan ke layanan ini melalui konfigurasi `AI_SERVICE_URL` di `backend/.env`, sesuai petunjuk pada README utama.

Dokumentasi endpoint tersedia melalui `/docs` dan spesifikasi OpenAPI melalui `/openapi.json`.

## 14. Important Notes

- File CSV di folder `outputs/` merupakan hasil analisis snapshot. Dashboard Streamlit membaca artefak tersebut dan juga memanggil backend API untuk data yang disediakan backend.
- Dashboard Streamlit dan frontend React adalah dua aplikasi berbeda; keduanya dapat menggunakan backend PesanKu yang sama.
- Tiga baris duplikat identik pada hasil validasi ditandai untuk pemeriksaan manual, bukan dihapus otomatis.
- Nilai `bagian_ayam` yang kosong pada menu non-ayam merupakan atribut yang tidak berlaku.
- Forecast adalah estimasi berbasis pola historis, bukan kepastian penjualan.
- Metrik evaluasi classifier notebook dan evaluasi internal AI Service berasal dari proses evaluasi yang berbeda.
- Jangan menyimpan kredensial database, JWT secret, API key, atau password di notebook maupun file yang di-commit ke repository.
