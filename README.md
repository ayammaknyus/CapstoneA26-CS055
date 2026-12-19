# PesanKu: Warung Nasi Ayam Mak Nyus

Aplikasi pemesanan, kasir, analitik penjualan, dan asisten AI untuk UMKM kuliner Warung Nasi Ayam Mak Nyus (Tim Capstone A26-CS055, Asah 2026).

---

## 1. Gambaran Umum Proyek

PesanKu menyatukan pengelolaan menu, stok, pencatatan pesanan, laporan penjualan, dan asisten berbasis AI dalam satu aplikasi web.

- **Pembeli** melihat daftar menu harian, mengustomisasi pesanan (bagian ayam, jenis nasi, timun, nasi dicetak), memesan lewat keranjang atau teks bebas AI, melacak status dengan kode `PK-XXXX` tanpa login, serta bertanya kepada asisten pelanggan.
- **Pemilik (Admin)** masuk dengan akun JWT untuk mengelola menu dan stok (termasuk stok per potongan ayam), memperbarui status pesanan dapur, mencatat pesanan kasir, memantau dashboard operasional dan analitik Data Science, melihat prakiraan penjualan 7 hari, mengatur keuangan usaha, mengekspor laporan CSV, serta memakai asisten analitik pemilik.

Identitas tim, status deliverable, dan catatan evaluasi capstone tersedia di [docs/PROJECT_BRIEF_A26-CS055.md](docs/PROJECT_BRIEF_A26-CS055.md).

---

## 2. Tech Stack

| Layer | Teknologi dan Library |
|---|---|
| Frontend | React 19, Vite 6, Tailwind CSS 4 (`@tailwindcss/vite`), `lucide-react`, native `fetch` API (dengan fallback Mock API `localStorage` bila `VITE_API_BASE_URL` kosong), Node built-in test runner (`node --test`). |
| Backend | Node.js (>= 20, ESM), Express 4, MySQL 8 (`mysql2`), JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`, `morgan`, `express-rate-limit`, `dotenv`, `swagger-ui-express` (OpenAPI 3.0). |
| AI Serving Service | Python 3.12, Flask 3, Gunicorn, SQLite Vector Store (`float32` cosine similarity), `scikit-learn` (TF-IDF + TruncatedSVD dan LogisticRegression 4 kelas), `pandas`, `numpy`, `requests`, opsi Google Gemini API (`gemini-2.0-flash`, `text-embedding-004`). |
| Data Science & Dashboard Terpisah | Python, Jupyter Notebook, Pandas, NumPy, Scikit-learn (Ridge Regression dan Naive Lag-7), Matplotlib, Seaborn, Plotly, Streamlit. |
| Integrasi & Deployment | WhatsApp Gateway Fonnte (`https://api.fonnte.com/send`), Docker (`Dockerfile.backend`, `Dockerfile.ai`), target hosting Vercel (`frontend/vercel.json`) untuk frontend dan Railway untuk backend, MySQL, serta Flask AI. |

---

## 3. Struktur Proyek

- `frontend/`: aplikasi React + Vite berarsitektur Atomic Design (`src/components/atoms/`, `molecules/`, `organisms/`), 6 halaman utama (`CustomerOrderPage`, `LoginPage`, `DashboardPage`, `OrdersPage`, `MenuManagementPage`, `ReportsPage`), layanan API (`src/services/`), hooks, utilitas, dan 20 file pengujian di `frontend/tests/`.
- `backend/`: REST API Express dengan skema MySQL (`backend/database/schema.sql`), migrasi startup (`src/database-migrations.js`), route modular (`src/routes/`), layanan bisnis (`src/services/`), spesifikasi Swagger UI (`src/openapi.js`), dan integration test (`backend/test/api.integration.test.js`).
- `ai-service/`: Flask AI Serving API (`app.py`), chatbot pembeli dan pemilik (`chatbot_service.py`), intent router 4 kelas (`intent_classifier.py`), SQLite vector store (`rag_vector_store.py`), preprocessing (`preprocessing.py`), skrip evaluasi (`evaluate_genai.py`), serta unit test (`test_ai_service.py`).
- `data-science/`: dataset CSV (`data/`), 4 notebook analisis dan evaluasi (`notebooks/`), skrip model (`models/sales_forecast.py`, `ai_insight.py`, `catatan_otomatis.py`), artefak CSV/JSON (`outputs/`), dokumentasi kolom (`DATA_DICTIONARY.md`), serta aplikasi dashboard Streamlit terpisah (`dashboard/`).
- `docs/`: dokumentasi data, preprocessing, dan evaluasi AI ([docs/AI_DATA_AND_EVALUATION.md](docs/AI_DATA_AND_EVALUATION.md)), panduan hosting ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)), dan ringkasan proyek ([docs/PROJECT_BRIEF_A26-CS055.md](docs/PROJECT_BRIEF_A26-CS055.md)).
- `Dockerfile.backend` & `Dockerfile.ai`: konfigurasi container untuk backend Express dan layanan Flask AI.

---

## 4. Sumber Data dan Penyimpanan

Penjelasan lengkap setiap kolom tersedia di [data-science/DATA_DICTIONARY.md](data-science/DATA_DICTIONARY.md) dan dokumentasi izin/privasi di [docs/AI_DATA_AND_EVALUATION.md](docs/AI_DATA_AND_EVALUATION.md).

### Dataset CSV (`data-science/data/`)

1. **`Dataset A26-CS055.csv`** (master menu): berisi 6 menu kategori `Makanan` (`m1` sampai `m6`) dengan harga Rp15.000 sampai Rp17.000, deskripsi, status ketersediaan, dan stok awal potongan ayam (masing-masing 20 untuk dada, paha bawah, sayap, dan paha atas; total 80). Daftar menu terdiri dari Nasi Ayam Goreng Kremes, Nasi Ayam Goreng Bawang Putih, Nasi Ayam Bakar Kalasan, Nasi Chicken Katsu, Nasi Ayam Bumbu Madura (Rp17.000), dan Nasi Dori Katsu (ikan dori, tidak memakai stok potongan ayam).
2. **`transaksi_flat.csv`** (riwayat transaksi historis): berisi 784 baris item, 19 kolom, 608 kode pesanan unik (`PK-1001` sampai `PK-1608`), dan 146 pseudonim pelanggan untuk periode 2 November sampai 1 Desember 2026 (30 hari, jam operasional 08:00 sampai 21:00 WIB). Ringkasan KPI snapshot di `data-science/outputs/dashboard_kpi.csv`: total pesanan 608, total penjualan valid Rp14.955.000, total item terjual 985, rata-rata nilai pesanan (AOV) Rp26.376, dan pesanan dibatalkan 41.

Aturan pengolahan dataset:
- Hitung jumlah pesanan dengan `nunique(kode_pesanan)`, bukan jumlah baris.
- Hitung total penjualan dengan menjumlahkan `subtotal` (nilai `total_pesanan` diulang di setiap baris item pesanan yang sama).
- Saring penjualan sah menggunakan `dihitung_sebagai_penjualan == "ya"` (mengeluarkan status `Dibatalkan`).
- Nilai `bagian_ayam` yang kosong pada 86 baris adalah Nasi Dori Katsu (bukan data hilang).

### Database MySQL dan Vector Store

Skema di `backend/database/schema.sql` terdiri dari 6 tabel:
- `users`: akun pemilik (`role = 'owner'`) dengan hash password `bcryptjs`.
- `menus`: master menu, harga, ketersediaan, `stok_umum`, dan stok per bagian ayam (`stok_dada`, `stok_paha_bawah`, `stok_sayap`, `stok_paha_atas`).
- `orders`: kode pesanan unik `PK-XXXX`, nama pelanggan, nomor WhatsApp opsional, catatan, status, total item, total nominal, serta provenance (`source`: `'live'` atau `'data-science'`, `source_order_id`).
- `order_items`: snapshot `menu_name`, `price`, `qty`, `subtotal`, dan `options` (JSON) sehingga penghapusan menu tidak menghapus histori transaksi.
- `ai_history`: riwayat keluaran layanan AI (insight, chat, rekomendasi, pengingat harian, log pengiriman WhatsApp).
- `finance_settings`: modal awal (`initial_capital`) dan biaya operasional bulanan (`monthly_operating_cost`).

Setiap backend dijalankan, `backend/src/server.js` otomatis menerapkan migrasi database lalu menyinkronkan master menu dan transaksi historis dari `data-science/data/` secara idempoten tanpa menimpa data transaksi `live`.

Untuk chatbot RAG, layanan Flask menyimpan vektor embedding L2-normalized di SQLite Vector DB (`ai-service/data/vector_store.db`) dengan dua namespace fisik terpisah: `customer` (menu publik dan FAQ) dan `owner` (omzet, estimasi laba sebelum HPP, stok menipis, ringkasan 7 hari).

---

## 5. Panduan Instalasi dan Konfigurasi

### Prasyarat

- Node.js 20 atau lebih baru dan npm.
- MySQL 8.0 atau lebih baru (aktif di mesin lokal).
- Python 3.10 sampai 3.12 (untuk Flask AI Service, model forecast, notebook, dan dashboard Streamlit).

### 1. Menyiapkan Backend dan MySQL

```bash
cd backend
npm install
```

Salin file contoh konfigurasi menjadi `.env` (macOS/Linux: `cp .env.example .env`, Windows PowerShell: `Copy-Item .env.example .env`), lalu sesuaikan nilainya:

```env
PORT=3000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173,http://127.0.0.1:5173

DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=password_mysql_anda
DB_NAME=pesanku_db

JWT_SECRET=buat-secret-acak-minimal-32-karakter
JWT_EXPIRES_IN=1d

# Opsional: kosongkan jika ingin memakai fallback berbasis aturan
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.0-flash

# Flask AI Serving API dan batas stok menipis
AI_SERVICE_URL=http://127.0.0.1:5001
LOW_STOCK_THRESHOLD=5

# Opsional: integrasi WhatsApp Fonnte
WHATSAPP_API_URL=https://api.fonnte.com/send
WHATSAPP_API_KEY=
WHATSAPP_OWNER_PHONE=

# Sesuaikan dengan path Python lokal yang memiliki pandas, numpy, dan scikit-learn
FORECAST_PYTHON=python

# Jam scheduler pengingat harian (WIB)
REMINDER_TIME=09:00

SEED_OWNER_NAME=Pemilik Warung Mak Nyus
SEED_OWNER_EMAIL=pemilik@maknyus.id
SEED_OWNER_PASSWORD=maknyus2026
```

Catatan: `JWT_SECRET` wajib minimal 32 karakter dan tidak boleh mengandung teks `ganti-dengan-secret`, jika tidak backend menolak dijalankan.

Buat database, tabel, dan akun pemilik awal, lalu jalankan server:

```bash
npm run db:init
npm run db:seed
npm run dev
```

- API aktif di `http://localhost:3000/api`
- Healthcheck: `http://localhost:3000/api/health`
- Swagger UI: `http://localhost:3000/api/docs` (spesifikasi OpenAPI di `/api/openapi.json`)
- Sinkronisasi manual CSV tanpa restart: `npm --prefix backend run db:import-menus` dan `npm --prefix backend run db:import-transactions`

Akun admin awal dari `npm run db:seed`:
- Email: `pemilik@maknyus.id`
- Password: `maknyus2026` (ganti `SEED_OWNER_PASSWORD` dan `JWT_SECRET` sebelum dipakai di produksi)

### 2. Menjalankan Flask AI Serving API (Disarankan)

Buka terminal baru dari root proyek:

```bash
cd ai-service
python -m pip install -r requirements.txt
python app.py
```

Layanan berjalan di `http://127.0.0.1:5001` dengan Swagger UI di `http://127.0.0.1:5001/docs`. Jika layanan Flask tidak aktif, backend Express tetap berjalan memakai fallback lokal.

### 3. Menjalankan Frontend React

Buka terminal baru dari root proyek:

```bash
cd frontend
npm install
```

Salin `.env.example` menjadi `.env` (`cp .env.example .env` atau `Copy-Item .env.example .env`) dan isi:

```env
VITE_API_BASE_URL=http://localhost:3000/api
```

Jalankan server pengembangan:

```bash
npm run dev
```

Buka URL yang ditampilkan Vite (umumnya `http://localhost:5173`). Jika `VITE_API_BASE_URL` dikosongkan, frontend berjalan dalam mode demo menggunakan Mock API berbasis `localStorage`.

### 4. Opsional: Notebook Data Science, Model Forecast, dan Dashboard Streamlit

- Menjalankan skrip forecast dari root proyek:
  ```bash
  python data-science/models/sales_forecast.py
  ```
  Keluaran ditulis ke `data-science/outputs/sales_forecast.json` dan `data-science/outputs/sales_forecast.csv`.
- Menjalankan notebook: buat virtual environment Python, pasang `pandas numpy scikit-learn matplotlib seaborn jupyter ipykernel`, lalu jalankan notebook di `data-science/notebooks/` berurutan dari `01` sampai `04` (rincian di [data-science/README.md](data-science/README.md)).
- Menjalankan dashboard Streamlit terpisah (memerlukan MySQL dan backend aktif):
  ```bash
  cd data-science/dashboard
  python -m pip install -r requirements.txt
  streamlit run app.py
  ```
  Dashboard terbuka di `http://localhost:8501` dan terhubung ke `http://localhost:3000/api` (dapat diubah melalui variabel lingkungan `PESANKU_API_BASE_URL`).

### 5. Deployment Publik

Panduan deployment lengkap ke Railway (MySQL, Backend Express via `Dockerfile.backend`, Flask AI via `Dockerfile.ai`) dan Vercel (frontend React) tersedia di [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## 6. Alur Penggunaan Aplikasi dan Petunjuk Penggunaan

### A. Alur Pembeli (Publik, Tanpa Login)

1. **Melihat dan mencari menu**: buka halaman utama storefront, cari menu lewat kolom pencarian, atau saring berdasarkan kategori (`Semua`, `Makanan`, `Paket`, `Minuman`, `Tambahan`).
2. **Memesan lewat keranjang**:
   - Menu ayam (kategori `Makanan` yang memuat kata ayam/chicken kecuali Chicken Katsu, serta kategori `Paket`) membuka modal kustomisasi untuk memilih bagian ayam sesuai stok tersisa, timun, nasi dicetak, dan jenis nasi (putih atau daun jeruk).
   - Menu makanan non-ayam (seperti Chicken Katsu dan Dori Katsu) memakai stok umum (`stokUmum`).
   - Pada panel ringkasan (sidebar di desktop atau bottom sheet di ponsel), isi nama pemesan, nomor WhatsApp (opsional), dan catatan, lalu kirim pesanan. Backend menghitung harga dari database dan memotong stok dalam satu transaksi MySQL (`FOR UPDATE`), lalu mengembalikan kode pesanan `PK-XXXX`.
3. **Memesan dari teks bebas AI**: isi teks pesanan pada kolom pesan cepat AI di panel ringkasan. Endpoint `POST /api/orders/ai-create` memvalidasi menu, ketersediaan, dan stok lalu langsung menyimpan pesanan tanpa langkah konfirmasi tambahan (batas 5 permintaan per menit per IP; jika nama tidak ditulis, nama pemesan diisi `"Pelanggan"`).
4. **Melacak pesanan**: buka menu **Lacak Pesanan** di header atau dari banner sukses, masukkan kode `PK-XXXX` untuk melihat status terbaru (`Menunggu`, `Diproses`, `Selesai`, atau `Dibatalkan`).
5. **Bertanya ke Asisten Pelanggan**: buka widget chat di pojok kanan bawah (`POST /api/orders/chat`, batas 20 pertanyaan per menit per IP). Chatbot hanya menjawab menu tersedia hari ini, harga, deskripsi, cara pesan, dan pelacakan. Jika tingkat kepedasan tidak tercatat di data menu, asisten tidak menebak dan mengarahkan pembeli bertanya ke penjual. Pertanyaan seputar omzet, laba, atau stok internal ditolak.

### B. Alur Pemilik / Admin (Wajib Login JWT)

1. **Masuk**: klik tombol masuk pemilik di header dan login menggunakan akun admin (`POST /api/auth/login`, dibatasi 20 percobaan per 15 menit). Sesi keluar otomatis ketika token JWT kedaluwarsa.
2. **Tab Dashboard**:
   - **Dashboard Analitik** (tampilan default, memuat ulang otomatis setiap 30 detik dan saat jendela aktif kembali): menampilkan analitik transaksi live 7 hari, analitik Data Science (historis dan live), prakiraan penjualan 7 hari dengan tombol **Hitung Prakiraan**, uji coba klasifikasi intent 4 kelas, dan riwayat hasil AI.
   - **Dashboard Operasional**: menampilkan 4 kartu KPI, grafik tren penjualan harian, daftar menu terlaris, serta **AI Insight** (ringkasan penjualan, rekomendasi menu, dan pengingat catatan).
   - **Asisten Analitik Pemilik**: widget chat pojok kanan bawah (`POST /api/reports/ai/chat`) untuk menanyakan omzet hari ini (WIB), estimasi laba hari ini sebelum HPP, ringkasan 7 hari, dan daftar stok menipis (`<= 5`).
3. **Tab Pencatatan Pesanan**: saring pesanan menurut status, perbarui status dapur, atau klik **Catat Pesanan Baru** untuk input kasir. Di modal kasir tersedia fitur **Draft AI (copas teks pesanan)** (`POST /api/orders/ai-draft`) yang mengisi keranjang sebagai draft untuk diperiksa sebelum disimpan.
4. **Tab Pengelolaan Menu**: tambah menu baru, cari menu, ubah harga/deskripsi/stok (4 potongan ayam atau stok umum), aktifkan atau nonaktifkan ketersediaan, dan hapus menu.
5. **Tab Riwayat Transaksi & Laporan**: saring transaksi berdasarkan rentang tanggal dan status, lihat total pendapatan valid dan rata-rata transaksi, ekspor data ke CSV, serta simpan pengaturan modal awal dan biaya operasional bulanan untuk menghitung estimasi balik modal.

### C. Integrasi WhatsApp Fonnte dan Pengingat Harian

- Jika `WHATSAPP_API_KEY` dikonfigurasi, sistem mengirim notifikasi pesanan baru (`PK-XXXX`) dan perubahan status ke nomor WhatsApp pembeli (bila diisi saat checkout), serta notifikasi pesanan baru ke `WHATSAPP_OWNER_PHONE` (bila diisi).
- Pemilik dapat mengirim pesan manual via `POST /api/orders/whatsapp-send`. Pesan masuk dari webhook Fonnte ke `POST /api/webhooks/whatsapp` (atau `/api/orders/whatsapp-webhook`) dibalas otomatis memakai chatbot pembeli.
- Scheduler pengingat harian berjalan bersama backend pada zona waktu `Asia/Jakarta` (default pukul 09:00, atur melalui `REMINDER_TIME=HH:mm`) dan menyimpan rekap catatan kemarin serta hari yang sama minggu lalu ke tabel `ai_history`. Scheduler tidak mengirim email atau push notification.

### D. Ringkasan Endpoint Backend API

Endpoint admin memerlukan header `Authorization: Bearer <token>`. Dokumentasi interaktif lengkap tersedia di `/api/docs`.

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| GET | `/api/health` | Publik | Pemeriksaan status API |
| GET | `/api/docs` & `/api/openapi.json` | Publik | Swagger UI dan spesifikasi OpenAPI |
| POST | `/api/auth/login` | Publik | Login pemilik dan menerima JWT |
| GET | `/api/auth/me` | Admin | Memeriksa sesi admin aktif |
| GET | `/api/menus` | Publik | Mengambil daftar menu |
| POST / PUT / DELETE | `/api/menus`, `/api/menus/:id` | Admin | Menambah, mengubah, atau menghapus menu dan stok |
| GET | `/api/orders/code/:code` | Publik | Melacak status pesanan berdasarkan kode `PK-XXXX` |
| POST | `/api/orders` | Publik | Membuat pesanan baru (validasi harga dan stok di backend) |
| POST | `/api/orders/ai-draft` | Publik | Mengubah teks pesanan menjadi draft keranjang tanpa menyimpan |
| POST | `/api/orders/ai-create` | Publik | Membaca teks pesanan, memvalidasi stok, lalu menyimpan (5 req/menit/IP) |
| POST | `/api/orders/chat` | Publik | Chatbot pelanggan berbasis Vector RAG (20 req/menit/IP) |
| GET | `/api/orders` | Admin | Mengambil seluruh daftar pesanan |
| PATCH | `/api/orders/:id/status` | Admin | Mengubah status pesanan |
| POST | `/api/orders/whatsapp-send` | Admin | Mengirim pesan WhatsApp manual melalui Fonnte |
| POST | `/api/webhooks/whatsapp` | Publik | Webhook masuk Fonnte yang membalas lewat chatbot pembeli |
| GET | `/api/reports/summary` | Admin | Ringkasan dashboard operasional |
| GET | `/api/reports/analytics` | Admin | Analitik transaksi live 7 hari terakhir |
| GET | `/api/reports/data-science` | Admin | Analitik seluruh transaksi historis dan live |
| GET / POST | `/api/reports/forecast`, `/api/reports/forecast/run` | Admin | Membaca atau menjalankan ulang prakiraan penjualan 7 hari |
| GET | `/api/reports/ai/insights` | Admin | Insight penjualan (Gemini dengan fallback aturan) |
| GET | `/api/reports/menu-recommendations` | Admin | Rekomendasi menu berbasis penjualan |
| GET | `/api/reports/note-reminders` | Admin | Pengingat catatan kemarin dan minggu lalu |
| GET / PUT | `/api/reports/finance` | Admin | Membaca atau menyimpan modal awal dan biaya operasional bulanan |
| POST | `/api/reports/ai/chat` | Admin | Asisten analitik pemilik |
| POST / GET | `/api/reports/ai/intent`, `/api/reports/ai/intent/evaluate` | Admin | Klasifikasi intent 4 kelas dan laporan evaluasinya |
| GET | `/api/reports/ai/history` | Admin | Riwayat output AI termasuk hasil scheduler harian |

---

## 7. Pengujian Sistem dan Evaluasi Model

### A. Automated Test

| Komponen | Perintah | Cakupan |
|---|---|---|
| Frontend | `cd frontend && npm test && npm run build` | 20 file uji di `frontend/tests/` mencakup atoms, molecules, organisms, hooks, 6 halaman, `api.js`, dan utilitas validasi/format/JWT/stok ayam. |
| Backend | `cd backend && npm test` | `backend/test/api.integration.test.js` membuat database MySQL sementara, menguji migrasi, auth JWT, CRUD menu, pemesanan dan pengurangan stok atomik, import CSV, laporan, fallback AI, serta webhook/outbound Fonnte, lalu menghapus DB sementara. |
| Flask AI Service | `cd ai-service && python -m unittest test_ai_service.py` | Menguji `/health`, OpenAPI/Swagger, router 4 intent + OOC (>= 10 kasus), Customer/Owner Vector RAG, guardrail kepedasan dan isolasi data, serta batas stok menipis. |
| Evaluasi GenAI & Intent | `cd ai-service && python evaluate_genai.py` | Memperbarui `data-science/outputs/genai_evaluation.json` dan `data-science/outputs/intent_evaluation.json`. |
| Dashboard Streamlit | Jalankan `test_api_client_unit.py`, `test_api_client.py`, `test_api.py` di `data-science/dashboard/` | Menguji client REST API dan integrasi endpoint dashboard Streamlit. |

Di Windows PowerShell 5.1, pisahkan perintah dengan `;` sebagai pengganti `&&`.

### B. Ringkasan Hasil Evaluasi Model (Artefak Tersimpan)

1. **Intent Classifier 4 Kelas** (`sklearn-tfidf-logreg-4class`, 40 sampel latih dan 36 sampel uji pada `data-science/outputs/intent_evaluation.json`):
   - Akurasi: **97,2%** (`0.972`), Macro F1: **0.972**.
   - Uji out-of-context (`outOfContextReport`): **14 dari 14** (100%) diarahkan ke `out-of-context-guard`.
   - Satu kesalahan pada split uji: 1 contoh `pemesanan` terprediksi sebagai `di_luar_konteks`.
2. **GenAI dan Vector RAG Guardrail** (`data-science/outputs/genai_evaluation.json`, dievaluasi terpisah dari metrik forecast):
   - `baseline_unconstrained_prompt`: **0/7** skenario patuh.
   - `vector_rag_with_guardrails`: **7/7** skenario patuh, rata-rata latensi lokal **1,55 ms**.
   - Artefak ini dijalankan dengan `geminiConfigured: false` (mode deterministik/aturan lokal, bukan evaluasi respons Gemini online).
3. **Prakiraan Penjualan 7 Hari** (`data-science/models/sales_forecast.py` dan `data-science/outputs/sales_forecast.json`, split kronologis 16 hari latih dan 7 hari uji dari data 30 hari):

| Model | MAE | RMSE | MAPE |
|---|---:|---:|---:|
| Naive Lag-7 | Rp110.143 | Rp138.151 | 25,41% |
| Ridge Regression (dipilih) | Rp67.652 | Rp80.601 | 15,26% |

---

## 8. Informasi Tambahan dan Catatan Implementasi

- **Integritas harga dan stok**: backend selalu mengambil nama dan harga menu dari MySQL (tidak mempercayai harga dari browser). Pembuatan pesanan dan pengurangan stok berjalan atomik dalam satu transaksi; bila stok tidak mencukupi, seluruh pesanan dibatalkan.
- **Aturan stok menu**: menu ayam mengurangi stok sesuai potongan (`dada`, `paha-atas`, `paha-bawah`, `sayap`), sedangkan menu kategori `Makanan` non-ayam mengurangi `stok_umum`. Menu `Nasi Dori Katsu` diimpor dengan stok umum awal `0` sampai stok umum diatur pemilik.
- **Estimasi laba dan balik modal**: karena HPP per menu tidak dicatat di database (tabel `menu_costs` dihapus pada migrasi), angka laba pada asisten pemilik adalah estimasi sebelum HPP (omzet dikurangi alokasi biaya operasional harian), bukan laba bersih. Estimasi bulan balik modal hanya dihitung ketika modal awal diisi dan riwayat penjualan mencakup minimal 90 hari.
- **Keterbatasan model forecast**: model hanya dilatih pada 30 hari data historis tanpa variabel promosi, cuaca, stok habis, hari libur, atau acara khusus, sehingga hasilnya merupakan perkiraan, bukan kepastian penjualan.
- **Keamanan API key**: `GEMINI_API_KEY` dan `WHATSAPP_API_KEY` hanya diproses di backend dan layanan AI, tidak pernah disimpan atau dikirim ke bundle frontend.
- **Catatan status proyek** (merujuk `docs/PROJECT_BRIEF_A26-CS055.md`):
  - URL deployment publik belum tercantum di repositori.
  - Uji provider WhatsApp Fonnte nyata, persetujuan pemilik, dan evaluasi respons Gemini online masih perlu dibuktikan terpisah.
  - Terdapat perbedaan pencatatan jumlah sampel latih classifier pada `docs/AI_DATA_AND_EVALUATION.md` (menyebut 31) dibanding artefak `intent_evaluation.json` dan `data-science/README.md` (mencatat 40), serta istilah asal dataset antara `DATA_DICTIONARY.md` dan `docs/AI_DATA_AND_EVALUATION.md` yang perlu diselaraskan sebelum pengumpulan akhir.
