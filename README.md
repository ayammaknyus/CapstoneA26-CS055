# PesanKu: Warung Nasi Ayam Mak Nyus

Aplikasi pemesanan dan kasir dengan frontend React + Vite serta backend Node.js, Express, dan MySQL.

## Struktur proyek

- `frontend/`: aplikasi React untuk pembeli dan admin.
- `backend/`: REST API, autentikasi JWT, dan koneksi database MySQL.
- `backend/database/schema.sql`: struktur tabel MySQL.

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

API tersedia di `http://localhost:3000/api`. Periksa koneksi melalui `http://localhost:3000/api/health`.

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
| POST | `/api/orders/ai-draft` | Admin | Mengubah teks pesanan menjadi draft; belum menyimpan pesanan |

Endpoint admin membutuhkan header `Authorization: Bearer <token>`.

## 5. Catatan implementasi

- Backend menyimpan akun, menu, stok, pesanan, dan rincian pesanan di MySQL.
- Backend mengambil harga dan nama menu dari database. Backend tidak mempercayai harga yang dikirim browser.
- Pembuatan pesanan dan pengurangan stok ayam berjalan dalam satu transaksi MySQL. Jika stok tidak cukup, backend membatalkan seluruh transaksi.
- Kode pesanan dibuat otomatis dengan format `PK-XXXX`.
- Penghapusan menu tidak menghapus nama dan harga menu dari riwayat transaksi karena rincian pesanan menyimpan snapshot data menu.
- Endpoint pelacakan pesanan dan daftar menu tetap dapat diakses tanpa login.
- Endpoint AI Insight memakai `GEMINI_API_KEY` di backend jika dikonfigurasi. Jika key kosong, API gagal, atau respons Gemini tidak valid, sistem memakai fallback berbasis aturan. API key tidak disimpan atau diproses di frontend.
- Endpoint pencatatan otomatis hanya menghasilkan draft pesanan. Pesanan baru tetap disimpan melalui `POST /orders` setelah konfirmasi kasir, sehingga stok dan pesanan tervalidasi dalam satu transaksi backend.
- Tab **Dashboard Analitik** pada aplikasi React menyediakan analitik transaksi live dan tab **Analitik Data Science** yang membaca KPI, tren harian/jam, status pesanan, performa menu, serta preferensi pelanggan dari database. Backend menyinkronkan histori `transaksi_flat.csv` saat mulai; data live dan historis disertakan dalam analitik tersebut.
- Jika `VITE_API_BASE_URL` kosong, frontend tetap menggunakan Mock API `localStorage` untuk pengembangan lokal.

## 6. Pengujian frontend

Dari folder `frontend`, jalankan:

```bash
npm test
npm run build
```
