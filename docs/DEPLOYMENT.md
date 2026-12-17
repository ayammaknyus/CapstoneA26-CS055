# Hosting PesanKu untuk Demo

Panduan ini menyiapkan frontend di Vercel dan backend, MySQL, serta layanan Flask AI di Railway.

## 1. Buat database di Railway

1. Buat project Railway dari repository GitHub ini.
2. Tambahkan layanan MySQL dari tombol **New**.
3. Catat nama layanan MySQL. Railway menyediakan variabel `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD`, dan `MYSQLDATABASE`.

## 2. Deploy backend

Tambahkan layanan baru dari repository yang sama, pilih branch `main`, lalu gunakan root repository `/`.

Tambahkan variabel berikut di **Variables**:

```text
RAILWAY_DOCKERFILE_PATH=Dockerfile.backend
```

Di **Variables**, tambahkan:

```text
NODE_ENV=production
DB_HOST=${{MySQL.MYSQLHOST}}
DB_PORT=${{MySQL.MYSQLPORT}}
DB_USER=${{MySQL.MYSQLUSER}}
DB_PASSWORD=${{MySQL.MYSQLPASSWORD}}
DB_NAME=${{MySQL.MYSQLDATABASE}}
JWT_SECRET=<secret-acak-minimal-32-karakter>
CLIENT_ORIGIN=<URL-frontend-Vercel>
AI_SERVICE_URL=http://${{AI.RAILWAY_PRIVATE_DOMAIN}}:${{AI.PORT}}
SEED_OWNER_NAME=Pemilik Warung Mak Nyus
SEED_OWNER_EMAIL=<email-pemilik>
SEED_OWNER_PASSWORD=<password-pemilik-yang-kuat>
```

Ganti `MySQL` dan `AI` di referensi variabel sesuai nama layanan di project Railway. Biarkan Railway menentukan `PORT`.

Set **Healthcheck Path** ke `/api/health` dan aktifkan **Public Networking → Generate Domain**.

## 3. Deploy layanan Flask AI

Tambahkan layanan ketiga dari repository dan branch yang sama. Gunakan root repository `/`, lalu isi variabel berikut:

```text
RAILWAY_DOCKERFILE_PATH=Dockerfile.ai
PORT=5001
```

Opsional, tambahkan `GEMINI_API_KEY` bila ingin memakai Gemini. Tanpa key, aplikasi memakai fallback yang tersedia. Set **Healthcheck Path** ke `/health`. Layanan AI tidak perlu domain publik.

## 4. Deploy frontend di Vercel

1. Impor repository ini di Vercel.
2. Set **Root Directory** ke `frontend`.
3. Tambahkan environment variable:

```text
VITE_API_BASE_URL=https://<domain-backend-railway>/api
```

4. Deploy. `frontend/vercel.json` sudah menentukan build Vite dan folder output `dist`.
5. Salin URL Vercel, lalu masukkan ke `CLIENT_ORIGIN` di layanan Backend Railway dan deploy ulang backend.

`VITE_API_BASE_URL` adalah konfigurasi publik yang tertanam pada bundle frontend. Jangan masukkan password, JWT secret, atau Gemini API key ke variabel dengan awalan `VITE_`.

## 5. Buat akun pemilik

Setelah MySQL dan Backend aktif, buka shell layanan Backend Railway dan jalankan satu kali:

```bash
cd /app/backend && npm run db:seed
```

Email dan password akun diambil dari `SEED_OWNER_EMAIL` dan `SEED_OWNER_PASSWORD` yang sudah diisi sebelumnya.

## 6. Periksa deployment

- Buka `https://<domain-backend-railway>/api/health`; respons sehat berisi `status: ok`.
- Buka URL Vercel, cek daftar menu, lalu masuk ke dashboard pemilik.
- Bila frontend menampilkan error CORS, pastikan `CLIENT_ORIGIN` sama persis dengan origin Vercel, termasuk `https://` dan tanpa garis miring di akhir.

## Catatan data dan paket

Saat backend mulai, aplikasi menjalankan migrasi dan menyinkronkan master menu serta transaksi dari CSV dalam repository. CSV transaksi saat ini berisi data historis demo. Gunakan database project khusus untuk deployment capstone ini.

Railway Free membatasi project sampai tiga layanan dan layanan dapat tidur saat tidak aktif. Vercel Hobby ditujukan untuk penggunaan personal/nonkomersial. Paket dan kuota dapat berubah; lihat halaman harga masing-masing sebelum menambah resource.
