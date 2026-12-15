# PesanKu: Warung Nasi Ayam Mak Nyus

Aplikasi pemesanan dan kasir dengan frontend React + Vite serta backend Node.js, Express, dan MySQL.

## Struktur proyek

- `frontend/`: aplikasi React untuk pembeli dan admin.
- `backend/`: REST API Express, autentikasi JWT, Swagger UI (`/api/docs`), dan koneksi database MySQL.
- `ai-service/`: REST API Flask untuk serving model AI (Vector DB RAG SQLite, Intent Router 4 kelas, Forecast Ridge Regression, dan GenAI Insight).
- `backend/database/schema.sql`: struktur tabel MySQL.
- `docs/AI_DATA_AND_EVALUATION.md`: dokumentasi sumber & izin data, preprocessing AI, evaluasi GenAI, uji out-of-context, dan catatan cakupan WhatsApp.

## Persyaratan

- Node.js 20 atau lebih baru.
- MySQL 8.0 atau lebih baru.
- npm.

## 1. Menyiapkan database dan backend

Buka terminal pada folder proyek, lalu jalankan:

```bash
cd backend
npm install
```

Salin `.env.example` menjadi `.env`, lalu sesuaikan koneksi MySQL. Di macOS/Linux gunakan `cp .env.example .env`. Di PowerShell gunakan `Copy-Item .env.example .env`. Contoh konfigurasi lokal:

```env
PORT=3000
CLIENT_ORIGIN=http://localhost:5173
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=password_mysql_anda
DB_NAME=pesanku_db
JWT_SECRET=buat-secret-acak-minimal-32-karakter
JWT_EXPIRES_IN=1d
SEED_OWNER_NAME=Pemilik Warung Mak Nyus
SEED_OWNER_EMAIL=pemilik@maknyus.id
SEED_OWNER_PASSWORD=maknyus2026
```

Pastikan layanan MySQL sudah berjalan. Buat database dan tabel, lalu masukkan akun admin serta menu awal:

```bash
npm run db:init
npm run db:seed
```

Setiap backend dimulai, master menu dan transaksi historis otomatis disinkronkan dari CSV di `data-science/data/`. Untuk sinkronisasi langsung tanpa restart, jalankan `npm --prefix backend run db:import-menus` dan `npm --prefix backend run db:import-transactions`.

Jalankan backend:

```bash
npm run dev
```

API tersedia di `http://localhost:3000/api`. Periksa koneksi melalui `http://localhost:3000/api/health` dan dokumentasi interaktif Swagger UI di `http://localhost:3000/api/docs`.

## 1b. Menjalankan Flask AI Serving API (disarankan)

Untuk mengaktifkan serving model AI berbasis Flask (Vector RAG dengan SQLite Vector DB, router intent 4 kelas, dan forecast HTTP), buka terminal lain dari root proyek dan jalankan:

```bash
cd ai-service
/opt/anaconda3/bin/python app.py
```

Layanan Flask berjalan di `http://127.0.0.1:5001` (Swagger UI di `http://127.0.0.1:5001/docs`) dan otomatis dipanggil oleh backend Express melalui `AI_SERVICE_URL=http://127.0.0.1:5001` di `backend/.env`. Jika Flask belum aktif, backend Express tetap memiliki fallback lokal.

## 2. Menjalankan frontend

Buka terminal baru dari folder proyek:

```bash
cd frontend
npm install
```

Salin `.env.example` menjadi `.env` (macOS/Linux: `cp .env.example .env`, PowerShell: `Copy-Item .env.example .env`). Pastikan nilainya:

```env
VITE_API_BASE_URL=http://localhost:3000/api
```

Kemudian jalankan:

```bash
npm run dev
```

Buka alamat yang ditampilkan Vite, biasanya `http://localhost:5173`.

## 3. Akun admin awal

Akun berikut dibuat oleh perintah `npm run db:seed`. Anda dapat menggantinya melalui variabel `SEED_OWNER_EMAIL` dan `SEED_OWNER_PASSWORD` di `backend/.env`.

- Email: `pemilik@maknyus.id`
- Password awal: `maknyus2026`

Ganti password awal dan `JWT_SECRET` sebelum aplikasi digunakan di lingkungan produksi.

## 4. Endpoint API

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| POST | `/api/auth/login` | Publik | Login admin dan menerima JWT |
| GET | `/api/auth/me` | Admin | Memeriksa sesi admin |
| GET | `/api/menus` | Publik | Mengambil daftar menu |
| POST | `/api/menus` | Admin | Menambah menu |
| PUT | `/api/menus/:id` | Admin | Mengubah menu atau stok |
| DELETE | `/api/menus/:id` | Admin | Menghapus menu |
| GET | `/api/orders` | Admin | Mengambil daftar pesanan |
| GET | `/api/orders/code/:code` | Publik | Melacak pesanan berdasarkan kode |
| POST | `/api/orders` | Publik | Membuat pesanan baru |
| PATCH | `/api/orders/:id/status` | Admin | Mengubah status pesanan |
| GET | `/api/reports/summary` | Admin | Ringkasan dashboard |
| GET | `/api/reports/analytics` | Admin | Analitik transaksi live 7 hari terakhir |
| GET | `/api/reports/data-science` | Admin | Analitik seluruh transaksi historis dan live |
| GET | `/api/reports/ai/insights` | Admin | Insight Gemini dari statistik penjualan dengan fallback aturan |
| GET | `/api/reports/menu-recommendations` | Admin | Rekomendasi menu berbasis penjualan dan Gemini |
| GET | `/api/reports/note-reminders` | Admin | Pengingat catatan kemarin dan hari yang sama minggu lalu |
| PUT | `/api/reports/finance` | Admin | Menyimpan modal, biaya operasional, dan HPP menu |
| GET | `/api/reports/finance` | Admin | Membaca estimasi keuangan dan status balik modal |
| POST | `/api/orders/ai-draft` | Publik | Mengubah teks pesanan menjadi draft keranjang; tidak menyimpan transaksi |
| POST | `/api/orders/ai-create` | Publik | Membaca teks pesanan, memvalidasi menu/stok, lalu langsung menyimpan transaksi; batas 5 request per menit per IP |

Endpoint admin membutuhkan header `Authorization: Bearer <token>`.

## 5. Catatan implementasi

- Backend menyimpan akun, menu, stok, pesanan, dan rincian pesanan di MySQL.
- Backend mengambil harga dan nama menu dari database. Backend tidak mempercayai harga yang dikirim browser.
- Pembuatan pesanan dan pengurangan stok ayam berjalan dalam satu transaksi MySQL. Jika stok tidak cukup, backend membatalkan seluruh transaksi.
- Kode pesanan dibuat otomatis dengan format `PK-XXXX`.
- Penghapusan menu tidak menghapus nama dan harga menu dari riwayat transaksi karena rincian pesanan menyimpan snapshot data menu.
- Endpoint pelacakan pesanan dan daftar menu tetap dapat diakses tanpa login.
- Endpoint AI Insight memakai `GEMINI_API_KEY` di backend jika dikonfigurasi. Jika key kosong, API gagal, atau respons Gemini tidak valid, sistem memakai fallback berbasis aturan. API key tidak disimpan atau diproses di frontend.
- Alur pelanggan `POST /orders/ai-create` langsung menyimpan pesanan hasil pembacaan teks setelah backend memvalidasi menu, ketersediaan, dan stok dalam transaksi MySQL. Tombol pemrosesan merupakan tindakan kirim pesanan; tidak ada langkah konfirmasi tambahan. Jika nama tidak disertakan, nama pesanan menjadi “Pelanggan”. Alur kasir `/orders/ai-draft` tetap menghasilkan draft untuk diperiksa sebelum transaksi disimpan.
- Tab **Dashboard Analitik** pada aplikasi React menyediakan analitik transaksi live dan tab **Analitik Data Science** yang membaca KPI, tren harian/jam, status pesanan, performa menu, preferensi pelanggan, serta prakiraan penjualan 7 hari dari database dan artefak model.
- Jika `VITE_API_BASE_URL` kosong, frontend tetap menggunakan Mock API `localStorage` untuk pengembangan lokal.
- Definisi OpenAPI tersedia pada `GET /api/openapi.json` dan dokumentasi interaktif Swagger UI dapat dicoba langsung pada `GET /api/docs`.
- Chatbot dibedakan per peran:
  - **Pembeli** (`POST /api/orders/chat`): menggunakan Vector RAG (SQLite Vector DB + embedding cosine similarity) dan router intent 4 kelas (`produk`, `pemesanan`, `keluhan`, `di_luar_konteks`) hanya untuk menu tersedia hari ini, harga, deskripsi, kepedasan (tidak menebak jika tidak tercatat; mengarahkan bertanya ke penjual), cara pesan, dan pelacakan. Data omzet/laba/stok internal diblokir.
  - **Pemilik** (`POST /api/reports/ai/chat`, wajib login): menjawab omzet hari ini, estimasi laba hari ini (**estimasi sebelum HPP, bukan laba bersih** bila HPP per menu belum tercatat), dan stok menu/bagian ayam menipis dengan batas default `LOW_STOCK_THRESHOLD=5` porsi/potongan.
- **Integrasi WhatsApp Fonnte (`https://api.fonnte.com/send`)**: Backend mendukung pengiriman notifikasi pesanan (`PK-XXXX`) dan pembaruan status otomatis ke `No. WhatsApp (opsional)` pembeli serta notifikasi ke `WHATSAPP_OWNER_PHONE`, pengiriman manual admin via `POST /api/orders/whatsapp-send`, dan webhook masuk Fonnte `POST /api/webhooks/whatsapp` yang membalas lewat chatbot pembeli. Isi `WHATSAPP_API_KEY` di `backend/.env` dengan token device Fonnte Anda. Alur salin-tempel (copas) teks pesanan manual (`/api/orders/ai-draft`) tetap tersedia. Detail evaluasi GenAI dan uji `>= 10` pertanyaan di luar konteks tersedia di [docs/AI_DATA_AND_EVALUATION.md](docs/AI_DATA_AND_EVALUATION.md).
- Scheduler pengingat harian berjalan bersama backend, memakai zona waktu `Asia/Jakarta`, dan default pukul 09:00. Ubah `REMINDER_TIME=HH:mm` di `backend/.env` untuk mengganti jam. Hasilnya tersimpan di riwayat AI; scheduler tidak mengirim email atau push notification.

## 6. Model prakiraan penjualan

Model pembanding dan evaluasi tersedia di `data-science/models/sales_forecast.py`. Script membaca `data-science/data/transaksi_flat.csv` dan `Dataset A26-CS055.csv`, mengagregasi pendapatan harian, lalu membandingkan:

- Baseline musiman `lag-7`: pendapatan hari diprediksi sama dengan pendapatan tujuh hari sebelumnya.
- Ridge Regression: memakai lag 1 hari, lag 7 hari, rata-rata rolling 7 hari, dan pola hari dalam seminggu.

Pembagian data dilakukan kronologis: 16 hari terakhir dari periode pelatihan pada model berjalan, 7 hari terakhir sebagai data uji. Hasil aktual pada dataset saat ini:

| Model | MAE | RMSE | MAPE |
|---|---:|---:|---:|
| Naive Lag 7 | Rp110.143 | Rp138.151 | 25.41% |
| Ridge Regression | Rp67.652 | Rp80.601 | 15.26% |

Ridge Regression dipilih karena MAE lebih rendah pada split uji. Prakiraan ini bukan kepastian penjualan. Keterbatasannya adalah data hanya mencakup 30 hari, tidak menggunakan promosi, cuaca, stok habis, hari libur, atau event khusus.

Jalankan dari root workspace:

```bash
/opt/anaconda3/bin/python data-science/models/sales_forecast.py
```

Artefak keluarannya:

- `data-science/outputs/sales_forecast.json`: metrik, hasil uji, dan prakiraan 7 hari.
- `data-science/outputs/sales_forecast.csv`: tabel prakiraan harian.

Install dependency dashboard/model:

```bash
cd data-science/dashboard
python3 -m pip install -r requirements.txt
```

Endpoint terautentikasi:

- `GET /api/reports/forecast`: membaca hasil prakiraan terakhir.
- `POST /api/reports/forecast/run`: tombol **Hitung Prakiraan** menjalankan model dan memuat hasil terbaru.
- `POST /api/reports/ai/chat`: asisten pemilik untuk omzet dan estimasi laba.
- `POST /api/orders/chat`: chatbot pelanggan publik, dibatasi 20 pertanyaan per menit per IP.
- `POST /api/reports/ai/intent`: classifier intent lokal 4 kelas.
- `GET /api/reports/ai/history`: riwayat output AI, termasuk hasil scheduler harian.

Tentukan interpreter Python pada `FORECAST_PYTHON` di `backend/.env`. Interpreter harus memiliki `pandas`, `numpy`, dan `scikit-learn`.

## 7. Pengujian frontend

Dari folder `frontend`, jalankan:

```bash
npm test
npm run build
```
